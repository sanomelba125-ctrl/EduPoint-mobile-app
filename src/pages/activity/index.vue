<script setup lang="ts">
import { ref, computed } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import {
  getActivityPageApi,
  signupActivityApi,
  cancelSignupActivityApi,
  getActivityStatusInfo,
  isActivityFull,
  promptCancelSignupModal,
  type ActivityItem,
  type ActivityStatusInfo
} from '@/api/activity'
import { getApiErrorMessage } from '@/utils/request'
import { getUnreadNoticeCountApi } from '@/api/notice'

// 5 大活动分类
const CATEGORIES = [
  { key: 'ALL', name: '全部' },
  { key: 'ACADEMIC', name: '学术科技' },
  { key: 'VOLUNTEER', name: '志愿公益' },
  { key: 'SPORTS', name: '体育竞技' },
  { key: 'PRACTICE', name: '实践文娱' },
  { key: 'OTHER', name: '其他拓展' }
]

const currentCategory = ref('ALL')
const searchKeyword = ref('')
const loading = ref(false)
const activityList = ref<ActivityItem[]>([])

const fetchActivities = async () => {
  loading.value = true
  try {
    const res = await getActivityPageApi({
      category: currentCategory.value === 'ALL' ? undefined : currentCategory.value,
      keyword: searchKeyword.value.trim() || undefined,
      page: 1,
      size: 50
    })
    activityList.value = res.records || []
  } catch (err: any) {
    uni.showToast({ title: err.message || '获取活动列表失败', icon: 'none' })
  } finally {
    loading.value = false
    uni.stopPullDownRefresh()
  }
}

const handleCategorySelect = (key: string) => {
  currentCategory.value = key
  fetchActivities()
}

const handleSearchInput = (e: any) => {
  searchKeyword.value = e.detail?.value ?? ''
  fetchActivities()
}

const handleClearSearch = () => {
  searchKeyword.value = ''
  fetchActivities()
}

// 重点推荐活动 (优先取有证书或高积分)
const featuredActivity = computed(() => {
  if (activityList.value.length === 0) return null
  return activityList.value.find(a => a.certificateEnabled === 1) || activityList.value[0]
})

const getPercent = (enrolled: number, limit: number) => {
  if (!limit || limit <= 0) return 0
  return Math.min(100, Math.round((enrolled / limit) * 100))
}

const getStatusBadge = (act: ActivityItem) => {
  const info = getActivityStatusInfo(act)
  return { text: info.statusLabel, type: info.statusType }
}

const goToDetail = (id: number) => {
  uni.navigateTo({
    url: `/pages/activity/detail?id=${id}`
  })
}

const goToCheckin = (actId?: any) => {
  const validId = typeof actId === 'number' && actId > 0 ? actId : null
  uni.navigateTo({
    url: validId ? `/pages/activity/checkin?actId=${validId}` : '/pages/activity/checkin'
  })
}

const goToMyRecords = () => {
  uni.navigateTo({
    url: '/pages/activity/records'
  })
}

const goToAiChat = () => {
  uni.navigateTo({
    url: '/pages/ai-chat/index'
  })
}

const unreadNoticeCount = ref(0)

const fetchUnreadNoticeCount = async () => {
  try {
    const count = await getUnreadNoticeCountApi()
    unreadNoticeCount.value = count || 0
  } catch (err) {
    // 忽略异常
  }
}

const goToNotices = () => {
  uni.navigateTo({
    url: '/pages/notice/index'
  })
}

// 主页直接取消报名/退出候补
const handleCancelSignup = (act: ActivityItem) => {
  const isWait = act.myEnrollmentStatus === 'WAITLIST'
  promptCancelSignupModal({
    title: act.title,
    isWaitlist: isWait,
    onConfirm: async () => {
      uni.showLoading({ title: '正在取消...', mask: true })
      try {
        const message = await cancelSignupActivityApi(act.id)
        uni.hideLoading()
        uni.showToast({ title: message || (isWait ? '已退出候补' : '已取消报名'), icon: 'success' })
        fetchActivities()
      } catch (err: any) {
        uni.hideLoading()
        uni.showToast({ title: getApiErrorMessage(err, '取消失败'), icon: 'none' })
      }
    }
  })
}

// 主页直接报名/申请候补
const handleQuickSignup = (act: ActivityItem) => {
  const isFull = isActivityFull(act)
  if (isFull && !act.waitlistEnabled) {
    uni.showToast({ title: '名额已满额，未开放候补', icon: 'none' })
    return
  }

  uni.showModal({
    title: isFull ? '申请候补确认' : '确认报名活动',
    content: isFull
      ? `正选名额已满，确认进入候补队列吗？\n当前排队序号预估为第 ${(act.waitlistCount || 0) + 1} 位。`
      : `确认报名「${act.title}」吗？\n出勤完成后可获得 +${act.points} 积分奖励。`,
    confirmText: isFull ? '确认候补' : '立即报名',
    cancelText: '取消',
    success: async (res) => {
      if (!res.confirm) return
      uni.showLoading({ title: '正在提交...', mask: true })
      try {
        const signRes = await signupActivityApi(act.id)
        uni.hideLoading()
        uni.showToast({ title: signRes?.message || (isFull ? '候补申请成功' : '报名成功'), icon: 'success' })
        fetchActivities()
      } catch (err: any) {
        uni.hideLoading()
        uni.showToast({ title: getApiErrorMessage(err, isFull ? '候补申请失败' : '报名失败'), icon: 'none' })
      }
    }
  })
}

// 卡片按钮操作调度（根据活动状态执行相应功能）
const handleCardAction = (act: ActivityItem, info: ActivityStatusInfo) => {
  if (info.disabled) return
  if (info.actionType === 'CHECKIN') {
    goToCheckin(act.id)
    return
  }
  if (info.actionType === 'WAIT_START') {
    uni.showToast({ title: '活动尚未开展，请于活动进行期间前往现场打卡', icon: 'none' })
    return
  }
  if (info.actionType === 'SIGNUP' || info.actionType === 'WAITLIST') {
    handleQuickSignup(act)
    return
  }
}

onPullDownRefresh(() => {
  fetchActivities()
  fetchUnreadNoticeCount()
})

onShow(() => {
  fetchActivities()
  fetchUnreadNoticeCount()
})
</script>

<template>
  <view class="hall-container">
    <!-- 顶部操作区：搜索 + 通知 + 扫码打卡 -->
    <view class="top-bar">
      <view class="search-box">
        <svg class="icon-svg search-icon" viewBox="0 0 24 24">
          <path d="M9.5,3A6.5,6.5 0 0,1 16,9.5C16,11.11 15.41,12.59 14.44,13.73L14.71,14H15.5L20.5,19L19,20.5L14,15.5V14.71L13.73,14.44C12.59,15.41 11.11,16 9.5,16A6.5,6.5 0 0,1 3,9.5A6.5,6.5 0 0,1 9.5,3M9.5,5C7,5 5,7 5,9.5C5,12 7,14 9.5,14C12,14 14,12 14,9.5C14,7 12,5 9.5,5Z"/>
        </svg>
        <input
          class="search-input"
          type="text"
          :value="searchKeyword"
          placeholder="搜索讲座、志愿、竞赛"
          placeholder-class="search-placeholder"
          @input="handleSearchInput"
        />
        <view v-if="searchKeyword" class="clear-btn" @click="handleClearSearch">
          <svg class="icon-svg" viewBox="0 0 24 24">
            <path d="M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z"/>
          </svg>
        </view>
      </view>

      <view class="notice-btn" @click="goToNotices">
        <svg class="icon-svg bell-svg" viewBox="0 0 24 24">
          <path d="M12 22C13.1 22 14 21.1 14 20H10C10 21.1 10.9 22 12 22M18 16V11C18 7.93 16.37 5.36 13.5 4.68V4C13.5 3.17 12.83 2.5 12 2.5C11.17 2.5 10.5 3.17 10.5 4V4.68C7.64 5.36 6 7.92 6 11V16L4 18V19H20V18L18 16Z"/>
        </svg>
        <view v-if="unreadNoticeCount > 0" class="bell-badge">
          {{ unreadNoticeCount > 99 ? '99+' : unreadNoticeCount }}
        </view>
      </view>

      <view class="scan-btn" @click="goToCheckin()">
        <svg class="icon-svg scan-svg" viewBox="0 0 24 24">
          <path d="M4,4H10V10H4V4M20,4V10H14V4H20M14,15H16V13H14V11H16V13H18V11H20V13H18V15H20V18H18V20H16V18H13V20H11V16H14V15M16,15V18H18V15H16M4,20V14H10V20H4M6,6V8H8V6H6M16,6V8H18V6H16M6,16V18H8V16H6M4,11H6V13H4V11M9,11H13V15H11V13H9V11M11,6H13V10H11V6M2,2V12H12V2H2M2,22H12V12H2V22M22,2H12V12H22V2M22,22V16H18V20H16V22H22Z"/>
        </svg>
        <text class="scan-text">扫码</text>
      </view>
    </view>

    <!-- 分类下划线切换栏（右侧渐隐提示可横滑） -->
    <view class="cat-bar">
      <scroll-view class="cat-scroll" scroll-x :show-scrollbar="false">
        <view class="cat-track">
          <view
            v-for="cat in CATEGORIES"
            :key="cat.key"
            class="cat-tab"
            :class="{ active: currentCategory === cat.key }"
            @click="handleCategorySelect(cat.key)"
          >
            {{ cat.name }}
          </view>
        </view>
      </scroll-view>
    </view>

    <!-- 焦点推荐活动 (深松绿画幅) -->
    <view
      v-if="featuredActivity && !searchKeyword && currentCategory === 'ALL'"
      class="featured-card"
      @click="goToDetail(featuredActivity.id)"
    >
      <view class="featured-top">
        <text class="featured-eyebrow">
          {{ featuredActivity.certificateEnabled ? '重点推荐 · 颁发证书' : '本期推荐' }}
        </text>
        <view class="featured-points">
          <text class="fp-plus">+</text>{{ featuredActivity.points }}<text class="fp-unit">积分</text>
        </view>
      </view>
      <view class="featured-title">{{ featuredActivity.title }}</view>
      <view class="featured-meta">
        <text>{{ (featuredActivity.startTime || '').slice(5, 16) }}</text>
        <text class="meta-dot">·</text>
        <text>{{ featuredActivity.locationName }}</text>
      </view>
    </view>

    <!-- 列表标题行 -->
    <view class="section-row">
      <text class="section-title">活动列表</text>
      <view class="section-link" @click="goToMyRecords">
        <text>我的记录</text>
        <svg class="icon-svg arrow-svg" viewBox="0 0 24 24">
          <path d="M8.59,16.58L13.17,12L8.59,7.41L10,6L16,12L10,18L8.59,16.58Z"/>
        </svg>
      </view>
    </view>

    <!-- 活动卡片流 -->
    <view class="activity-list-wrap">
      <view
        v-for="act in activityList"
        :key="act.id"
        class="act-item-card"
        @click="goToDetail(act.id)"
      >
        <!-- 头部元数据 -->
        <view class="act-top-meta">
          <text class="cat-label">{{ act.categoryName || '校园活动' }}</text>
          <view class="status-tag" :class="`status-${getStatusBadge(act).type}`">
            <view class="status-dot" />
            <text>{{ getStatusBadge(act).text }}</text>
          </view>
        </view>

        <!-- 标题 -->
        <view class="act-card-title">{{ act.title }}</view>

        <!-- 时间与地点 -->
        <view class="act-card-row">
          <svg class="icon-svg row-svg" viewBox="0 0 24 24">
            <path d="M12,20A8,8 0 0,0 20,12A8,8 0 0,0 12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20M12,2A10,10 0 0,1 22,12A10,10 0 0,1 12,22A10,10 0 0,1 2,12A10,10 0 0,1 12,2M12.5,7V12.25L17,14.92L16.25,16.15L11,13V7H12.5Z"/>
          </svg>
          <text class="row-text">{{ (act.startTime || '').slice(5, 16) }} 至 {{ (act.endTime || '').slice(11, 16) }}</text>
        </view>
        <view class="act-card-row">
          <svg class="icon-svg row-svg" viewBox="0 0 24 24">
            <path d="M12,2C15.31,2 18,4.69 18,8C18,12.5 12,22 12,22C12,22 6,12.5 6,8C6,4.69 8.69,2 12,2M12,6A2,2 0 0,0 10,8A2,2 0 0,0 12,10A2,2 0 0,0 14,8A2,2 0 0,0 12,6Z"/>
          </svg>
          <text class="row-text">{{ act.locationName }}</text>
        </view>

        <!-- 底部：名额进度 + 积分奖励 -->
        <view class="act-bottom-info">
          <view class="quota-box">
            <view class="quota-line">
              <text class="quota-text">
                {{ act.registrationLimit > 0 ? `${act.enrolledCount}/${act.registrationLimit} 人` : `已报 ${act.enrolledCount} 人` }}
              </text>
              <text v-if="act.registrationLimit <= 0" class="quota-unlimited">不限名额</text>
              <text v-else-if="isActivityFull(act) && act.waitlistEnabled" class="waitlist-hint">
                候补 {{ act.waitlistCount || 0 }}
              </text>
            </view>
            <view v-if="act.registrationLimit > 0" class="act-progress-track">
              <view
                class="act-progress-fill"
                :class="{ full: isActivityFull(act) }"
                :style="{ width: `${getPercent(act.enrolledCount, act.registrationLimit)}%` }"
              />
            </view>
          </view>
          <view class="points-val">
            <text class="points-plus">+</text>{{ act.points }}<text class="points-unit">积分</text>
          </view>
        </view>
      </view>

      <!-- 空状态 -->
      <app-empty
        v-if="!loading && activityList.length === 0"
        icon="folder"
        title="暂无符合条件的活动"
        desc="切换分类，或下拉刷新看看新发布的活动"
      />
    </view>

    <!-- 全局悬浮 AI 智能客服入口 -->
    <view class="floating-ai-btn" @click="goToAiChat">
      <app-icon name="sparkles" :size="40" color="#F6F3EC" stroke-width="1.8" />
    </view>
  </view>
</template>

<style scoped>
.hall-container {
  min-height: 100vh;
  background-color: #F5F3EE;
  padding-bottom: 40rpx;
}

.icon-svg {
  width: 32rpx;
  height: 32rpx;
  fill: currentColor;
  flex-shrink: 0;
}

/* ============ 顶部操作区 ============ */
.top-bar {
  display: flex;
  align-items: center;
  gap: 16rpx;
  padding: 20rpx 32rpx 16rpx;
}

.search-box {
  flex: 1;
  display: flex;
  align-items: center;
  background-color: #FFFFFF;
  border: 1rpx solid #E9E6DF;
  border-radius: 18rpx;
  padding: 0 22rpx;
  height: 76rpx;
  transition: border-color 0.2s ease;
}

.search-box:focus-within {
  border-color: #0E6A4E;
}

.search-icon {
  width: 28rpx;
  height: 28rpx;
  margin-right: 14rpx;
  fill: #8A9099;
}

.search-input {
  flex: 1;
  font-size: 26rpx;
  color: #1D2129;
  height: 100%;
}

.search-placeholder {
  color: #A6ABB3;
  font-size: 25rpx;
}

.clear-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36rpx;
  height: 36rpx;
}

.clear-btn .icon-svg {
  width: 24rpx;
  height: 24rpx;
  fill: #B0B5BC;
}

.notice-btn {
  position: relative;
  width: 76rpx;
  height: 76rpx;
  border-radius: 18rpx;
  background-color: #FFFFFF;
  border: 1rpx solid #E9E6DF;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.notice-btn:active {
  background-color: #F1EFE9;
}

.bell-svg {
  width: 34rpx;
  height: 34rpx;
  fill: #4A5058;
}

.bell-badge {
  position: absolute;
  top: -8rpx;
  right: -8rpx;
  min-width: 28rpx;
  height: 28rpx;
  line-height: 24rpx;
  padding: 0 6rpx;
  background-color: #B23B33;
  color: #FFFFFF;
  font-size: 18rpx;
  font-weight: 600;
  border-radius: 14rpx;
  text-align: center;
  border: 2rpx solid #F5F3EE;
}

.scan-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8rpx;
  background-color: #0E6A4E;
  height: 76rpx;
  padding: 0 26rpx;
  border-radius: 18rpx;
  flex-shrink: 0;
}

.scan-btn:active {
  background-color: #0B563F;
}

.scan-svg {
  width: 30rpx;
  height: 30rpx;
  fill: #FFFFFF;
}

.scan-text {
  font-size: 25rpx;
  font-weight: 600;
  color: #FFFFFF;
}

/* ============ 分类下划线栏 ============ */
.cat-bar {
  position: relative;
  background-color: #F5F3EE;
}

.cat-bar::after {
  content: '';
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 56rpx;
  background: linear-gradient(to right, rgba(245, 243, 238, 0), #F5F3EE 85%);
  pointer-events: none;
  z-index: 2;
}

.cat-scroll {
  white-space: nowrap;
}

.cat-track {
  display: inline-flex;
  padding: 8rpx 56rpx 0 32rpx;
  gap: 44rpx;
}

.cat-tab {
  flex-shrink: 0;
  position: relative;
  padding: 14rpx 0 18rpx;
  font-size: 27rpx;
  color: #7A818B;
  font-weight: 500;
  transition: color 0.2s ease;
}

.cat-tab.active {
  color: #1D2129;
  font-weight: 700;
}

.cat-tab.active::after {
  content: '';
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  bottom: 4rpx;
  width: 32rpx;
  height: 6rpx;
  border-radius: 3rpx;
  background-color: #0E6A4E;
}

/* ============ 焦点推荐 ============ */
.featured-card {
  margin: 20rpx 32rpx 8rpx;
  background-color: #0C4B38;
  border-radius: 24rpx;
  padding: 30rpx 30rpx 32rpx;
  color: #F6F3EC;
  position: relative;
  overflow: hidden;
}

/* 右下角的同心圆环装饰：克制地增加一点版画感 */
.featured-card::after {
  content: '';
  position: absolute;
  right: -70rpx;
  bottom: -90rpx;
  width: 260rpx;
  height: 260rpx;
  border-radius: 50%;
  border: 1rpx solid rgba(246, 243, 236, 0.14);
  box-shadow: 0 0 0 40rpx rgba(246, 243, 236, 0.04);
  pointer-events: none;
}

.featured-card:active {
  opacity: 0.94;
}

.featured-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 18rpx;
}

.featured-eyebrow {
  font-size: 20rpx;
  letter-spacing: 2rpx;
  color: rgba(246, 243, 236, 0.62);
  font-weight: 500;
}

.featured-points {
  font-size: 30rpx;
  font-weight: 700;
  color: #F0CE93;
  font-variant-numeric: tabular-nums;
}

.fp-plus {
  font-size: 24rpx;
  margin-right: 2rpx;
}

.fp-unit {
  font-size: 20rpx;
  font-weight: 400;
  margin-left: 6rpx;
  color: rgba(240, 206, 147, 0.75);
}

.featured-title {
  font-size: 34rpx;
  font-weight: 700;
  line-height: 1.45;
  letter-spacing: 0.5rpx;
  margin-bottom: 16rpx;
  padding-right: 40rpx;
}

.featured-meta {
  display: flex;
  align-items: center;
  gap: 10rpx;
  font-size: 22rpx;
  color: rgba(246, 243, 236, 0.62);
  overflow: hidden;
  white-space: nowrap;
}

.featured-meta text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta-dot {
  opacity: 0.5;
  flex-shrink: 0;
}

/* ============ 列表标题行 ============ */
.section-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 26rpx 32rpx 6rpx;
}

.section-title {
  font-size: 30rpx;
  font-weight: 700;
  color: #1D2129;
  letter-spacing: 0.5rpx;
}

.section-link {
  display: flex;
  align-items: center;
  gap: 2rpx;
  font-size: 24rpx;
  color: #7A818B;
}

.section-link:active {
  color: #0E6A4E;
}

.arrow-svg {
  width: 22rpx;
  height: 22rpx;
  fill: currentColor;
}

/* ============ 活动卡片 ============ */
.activity-list-wrap {
  padding: 14rpx 32rpx 190rpx;
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.act-item-card {
  background-color: #FFFFFF;
  border-radius: 22rpx;
  border: 1rpx solid #ECE9E2;
  padding: 26rpx 28rpx 24rpx;
  transition: transform 0.15s ease;
}

.act-item-card:active {
  transform: scale(0.992);
}

.act-top-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 14rpx;
}

.cat-label {
  font-size: 21rpx;
  font-weight: 600;
  color: #0E6A4E;
  letter-spacing: 1rpx;
}

.status-tag {
  display: flex;
  align-items: center;
  gap: 8rpx;
  font-size: 22rpx;
  color: #7A818B;
}

.status-dot {
  width: 10rpx;
  height: 10rpx;
  border-radius: 50%;
  background-color: #B4B9C0;
}

.status-success .status-dot { background-color: #0E6A4E; }
.status-success { color: #0E6A4E; }

.status-warning .status-dot { background-color: #A06A17; }
.status-warning { color: #A06A17; }

.status-primary .status-dot { background-color: #0E6A4E; }
.status-primary { color: #0E6A4E; }

.status-info .status-dot { background-color: #9AA1AB; }
.status-info { color: #7A818B; }

.status-danger .status-dot { background-color: #B23B33; }
.status-danger { color: #B23B33; }

.act-card-title {
  font-size: 30rpx;
  font-weight: 600;
  color: #1D2129;
  line-height: 1.5;
  margin-bottom: 16rpx;
}

.act-card-row {
  display: flex;
  align-items: center;
  gap: 12rpx;
  font-size: 23rpx;
  color: #6B7280;
  margin-bottom: 10rpx;
}

.row-svg {
  width: 26rpx;
  height: 26rpx;
  fill: #9AA1AB;
}

.row-text {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 底部：名额进度 + 积分 */
.act-bottom-info {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 24rpx;
  margin-top: 20rpx;
  padding-top: 20rpx;
  border-top: 1rpx solid #F1EEE7;
}

.quota-box {
  flex: 1;
  min-width: 0;
}

.quota-line {
  display: flex;
  align-items: center;
  gap: 10rpx;
  margin-bottom: 12rpx;
}

.quota-text {
  font-size: 22rpx;
  color: #8A9099;
  font-variant-numeric: tabular-nums;
}

.waitlist-hint {
  font-size: 20rpx;
  color: #A06A17;
}

.quota-unlimited {
  font-size: 20rpx;
  color: #0E6A4E;
}

.act-progress-track {
  height: 6rpx;
  background-color: #F0EDE6;
  border-radius: 3rpx;
  overflow: hidden;
  max-width: 300rpx;
}

.act-progress-fill {
  height: 100%;
  background-color: #0E6A4E;
  border-radius: 3rpx;
  transition: width 0.3s ease;
}

.act-progress-fill.full {
  background-color: #A06A17;
}

.points-val {
  flex-shrink: 0;
  font-size: 32rpx;
  font-weight: 700;
  color: #A06A17;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.points-plus {
  font-size: 24rpx;
  margin-right: 2rpx;
}

.points-unit {
  font-size: 20rpx;
  font-weight: 400;
  color: #8A9099;
  margin-left: 6rpx;
}

/* ============ 悬浮 AI 客服 ============ */
.floating-ai-btn {
  position: fixed;
  right: 32rpx;
  bottom: calc(32rpx + var(--window-bottom, 50px) + env(safe-area-inset-bottom, 0px));
  z-index: 99;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 96rpx;
  height: 96rpx;
  border-radius: 50%;
  background-color: #1D2129;
  box-shadow: 0 12rpx 32rpx rgba(29, 33, 41, 0.28);
}

.floating-ai-btn:active {
  transform: scale(0.93);
}
</style>
