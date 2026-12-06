<script setup lang="ts">
import { ref } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import {
  getMyActivitiesApi,
  cancelSignupActivityApi,
  type MyActivityItem
} from '@/api/activity'
import { getApiErrorMessage } from '@/utils/request'
import { resolveImageUrl } from '@/utils/image'
import { promptCancelSignupModal } from '@/utils/activityStatus'

const currentTab = ref<number | undefined>(undefined) // undefined = 全部, 1 = 已报名, 2 = 已完成, 4 = 候补中, 3 = 已失效
const loading = ref(false)
const recordList = ref<MyActivityItem[]>([])

const fetchRecords = async () => {
  loading.value = true
  try {
    const res = await getMyActivitiesApi({
      status: currentTab.value,
      page: 1,
      size: 50
    })
    recordList.value = res.records || []
  } catch (err: any) {
    uni.showToast({ title: err?.message || '获取记录失败', icon: 'none' })
  } finally {
    loading.value = false
    uni.stopPullDownRefresh()
  }
}

const handleTabChange = (val?: number) => {
  currentTab.value = val
  fetchRecords()
}

const handleCancelSignup = (actId: number, title: string, isWaitlist: boolean) => {
  promptCancelSignupModal({
    title,
    isWaitlist,
    onConfirm: async () => {
      uni.showLoading({ title: isWaitlist ? '正在退出候补...' : '正在取消...', mask: true })
      try {
        const message = await cancelSignupActivityApi(actId)
        uni.hideLoading()
        uni.showToast({ title: message || (isWaitlist ? '已退出候补' : '已取消报名'), icon: 'success' })
        fetchRecords()
      } catch (err: any) {
        uni.hideLoading()
        uni.showToast({ title: getApiErrorMessage(err, '取消失败'), icon: 'none' })
      }
    }
  })
}

const goToCheckin = (actId: number) => {
  uni.navigateTo({
    url: `/pages/activity/checkin?actId=${actId}`
  })
}

const goToDetail = (actId: number) => {
  uni.navigateTo({
    url: `/pages/activity/detail?id=${actId}`
  })
}

const viewCert = (activityId: number) => {
  uni.navigateTo({
    url: `/pages/certificate/index?activityId=${activityId}`
  })
}

onPullDownRefresh(() => {
  fetchRecords()
})

onShow(() => {
  fetchRecords()
})
</script>

<template>
  <view class="records-page">
    <!-- 状态下划线切换 -->
    <view class="tab-segments">
      <view
        class="tab-item"
        :class="{ active: currentTab === undefined }"
        @click="handleTabChange(undefined)"
      >
        全部
      </view>
      <view
        class="tab-item"
        :class="{ active: currentTab === 1 }"
        @click="handleTabChange(1)"
      >
        已报名
      </view>
      <view
        class="tab-item"
        :class="{ active: currentTab === 4 }"
        @click="handleTabChange(4)"
      >
        候补中
      </view>
      <view
        class="tab-item"
        :class="{ active: currentTab === 2 }"
        @click="handleTabChange(2)"
      >
        已完成
      </view>
      <view
        class="tab-item"
        :class="{ active: currentTab === 3 }"
        @click="handleTabChange(3)"
      >
        已失效
      </view>
    </view>

    <!-- 记录列表 -->
    <view class="records-list">
      <view
        v-for="rec in recordList"
        :key="rec.id"
        class="record-card"
        @click="goToDetail(rec.activityId)"
      >
        <view class="record-header">
          <text class="tag-category">{{ rec.categoryName || '校园活动' }}</text>
          <view class="status-pill" :class="`status-${rec.status}`">
            <view class="status-dot" />
            <template v-if="rec.status === 1">已报名</template>
            <template v-else-if="rec.status === 2">已完成</template>
            <template v-else-if="rec.status === 4">{{ rec.queueNumber ? `候补第 ${rec.queueNumber} 位` : '候补中' }}</template>
            <template v-else>已失效</template>
          </view>
        </view>

        <view class="record-body">
          <image
            v-if="rec.coverImage"
            class="cover-thumb"
            :src="resolveImageUrl(rec.coverImage)"
            mode="aspectFill"
          />
          <view class="record-content">
            <view class="record-title">{{ rec.title }}</view>

            <view class="record-row">
              <svg class="row-svg" viewBox="0 0 24 24">
                <path d="M12,20A8,8 0 0,0 20,12A8,8 0 0,0 12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20M12,2A10,10 0 0,1 22,12A10,10 0 0,1 12,22A10,10 0 0,1 2,12A10,10 0 0,1 12,2M12.5,7V12.25L17,14.92L16.25,16.15L11,13V7H12.5Z"/>
              </svg>
              <text class="row-text">{{ rec.startTime }}{{ rec.endTime ? ` 至 ${rec.endTime}` : ' 开始' }}</text>
            </view>
            <view class="record-row">
              <svg class="row-svg" viewBox="0 0 24 24">
                <path d="M12,2C15.31,2 18,4.69 18,8C18,12.5 12,22 12,22C12,22 6,12.5 6,8C6,4.69 8.69,2 12,2M12,6A2,2 0 0,0 10,8A2,2 0 0,0 12,10A2,2 0 0,0 14,8A2,2 0 0,0 12,6Z"/>
              </svg>
              <text class="row-text">{{ rec.locationName }}</text>
            </view>
          </view>
        </view>

        <!-- 打卡记录 -->
        <view v-if="rec.status === 2 && rec.checkinTime" class="checkin-stamp-row">
          <text class="stamp-text">打卡 {{ rec.checkinTime }}</text>
          <text class="stamp-pts">+{{ rec.pointsAwarded || rec.points }} 积分已入账</text>
        </view>

        <!-- 底部操作 -->
        <view
          v-if="rec.status === 1 || rec.status === 4 || (rec.status === 2 && rec.certificateEnabled)"
          class="record-actions"
          @click.stop
        >
          <view class="action-left">
            <text v-if="rec.status === 1 || rec.status === 4" class="points-badge">完成 +{{ rec.points }} 积分</text>
          </view>

          <view class="action-right">
            <template v-if="rec.status === 1">
              <button
                class="act-btn btn-danger-outline"
                @click="handleCancelSignup(rec.activityId, rec.title, false)"
              >
                取消报名
              </button>
              <button
                class="act-btn btn-primary"
                @click="goToCheckin(rec.activityId)"
              >
                扫码打卡
              </button>
            </template>

            <template v-else-if="rec.status === 4">
              <button
                class="act-btn btn-warning-outline"
                @click="handleCancelSignup(rec.activityId, rec.title, true)"
              >
                退出候补
              </button>
            </template>

            <template v-else-if="rec.status === 2 && rec.certificateEnabled">
              <button
                class="act-btn btn-success-outline"
                @click="viewCert(rec.activityId)"
              >
                查看证书
              </button>
            </template>
          </view>
        </view>
      </view>

      <!-- 空状态 -->
      <app-empty
        v-if="!loading && recordList.length === 0"
        icon="folder"
        :title="currentTab ? '该分类下暂无记录' : '暂无活动记录'"
        desc="去活动广场看看正在报名的讲座与志愿项目"
      />
    </view>
  </view>
</template>

<style scoped>
.records-page {
  min-height: 100vh;
  background-color: #F5F3EE;
  padding-bottom: 40rpx;
}

/* ============ 顶部状态切换 ============ */
.tab-segments {
  display: flex;
  background-color: #F5F3EE;
  padding: 0 16rpx;
  position: sticky;
  top: var(--window-top, 0);
  z-index: 20;
}

.tab-item {
  flex: 1;
  text-align: center;
  height: 88rpx;
  line-height: 88rpx;
  font-size: 26rpx;
  color: #7A818B;
  position: relative;
  transition: color 0.2s;
}

.tab-item.active {
  color: #1D2129;
  font-weight: 700;
}

.tab-item.active::after {
  content: '';
  position: absolute;
  bottom: 8rpx;
  left: 50%;
  transform: translateX(-50%);
  width: 32rpx;
  height: 6rpx;
  background-color: #0E6A4E;
  border-radius: 3rpx;
}

/* ============ 记录卡片 ============ */
.records-list {
  padding: 12rpx 32rpx;
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.record-card {
  background-color: #FFFFFF;
  border-radius: 22rpx;
  border: 1rpx solid #ECE9E2;
  padding: 26rpx 28rpx 24rpx;
  transition: transform 0.15s ease;
}

.record-card:active {
  transform: scale(0.992);
}

.record-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16rpx;
}

.tag-category {
  font-size: 21rpx;
  font-weight: 600;
  color: #0E6A4E;
  letter-spacing: 1rpx;
}

.status-pill {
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

.status-1 { color: #0E6A4E; }
.status-1 .status-dot { background-color: #0E6A4E; }

.status-2 { color: #0E6A4E; }
.status-2 .status-dot { background-color: #0E6A4E; }

.status-3 { color: #9AA1AB; }
.status-3 .status-dot { background-color: #C3C8CF; }

.status-4 { color: #A06A17; }
.status-4 .status-dot { background-color: #A06A17; }

.record-body {
  display: flex;
  gap: 20rpx;
  align-items: flex-start;
  margin-bottom: 8rpx;
}

.cover-thumb {
  width: 132rpx;
  height: 132rpx;
  border-radius: 16rpx;
  background-color: #F1EFE9;
  flex-shrink: 0;
}

.record-content {
  flex: 1;
  min-width: 0;
}

.record-title {
  font-size: 29rpx;
  font-weight: 600;
  color: #1D2129;
  margin-bottom: 14rpx;
  line-height: 1.45;
}

.record-row {
  display: flex;
  align-items: center;
  gap: 12rpx;
  font-size: 23rpx;
  color: #6B7280;
  margin-bottom: 8rpx;
}

.row-svg {
  width: 24rpx;
  height: 24rpx;
  fill: #A2A8B0;
  flex-shrink: 0;
}

.row-text {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.checkin-stamp-row {
  display: flex;
  justify-content: space-between;
  background-color: #F3F8F5;
  border-radius: 12rpx;
  padding: 14rpx 20rpx;
  margin: 16rpx 0 4rpx;
  font-size: 21rpx;
}

.stamp-text {
  color: #6B7280;
}

.stamp-pts {
  font-weight: 600;
  color: #0E6A4E;
}

.record-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 18rpx;
  padding-top: 18rpx;
  border-top: 1rpx solid #F5F2EB;
}

.points-badge {
  font-size: 24rpx;
  font-weight: 600;
  color: #A06A17;
}

.action-right {
  display: flex;
  gap: 14rpx;
  margin-left: auto;
}

.act-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 60rpx;
  line-height: 1;
  font-size: 22rpx;
  padding: 0 26rpx;
  border-radius: 999rpx;
  border: none;
  font-weight: 500;
  margin: 0;
  white-space: nowrap;
}

.act-btn::after {
  border: none;
}

.act-btn:active {
  opacity: 0.8;
}

.btn-primary {
  background-color: #0E6A4E;
  color: #FFFFFF;
}

.btn-danger-outline {
  background-color: #FFFFFF;
  border: 1rpx solid #E6E2DA;
  color: #6B7280;
}

.btn-warning-outline {
  background-color: #FFFFFF;
  border: 1rpx solid #E6E2DA;
  color: #A06A17;
}

.btn-success-outline {
  background-color: #F3F8F5;
  color: #0E6A4E;
}
</style>
