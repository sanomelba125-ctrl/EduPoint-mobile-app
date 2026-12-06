<script setup lang="ts">
import { ref, computed } from 'vue'
import { onPullDownRefresh, onReachBottom, onShow } from '@dcloudio/uni-app'
import {
  getMyNoticesApi,
  getUnreadNoticeCountApi,
  markNoticeAsReadApi,
  markAllNoticesAsReadApi,
  deleteNoticeApi,
  type SysNoticeVO
} from '@/api/notice'

// 筛选标签类型定义
type TabType = 'all' | 'unread' | 'activity' | 'points' | 'gift'

const activeTab = ref<TabType>('all')
const noticeList = ref<SysNoticeVO[]>([])
const unreadCount = ref(0)
const loading = ref(false)
const refreshing = ref(false)
const page = ref(1)
const pageSize = 30
const hasMore = ref(true)

// 当前选中的详情弹窗通知
const detailNotice = ref<SysNoticeVO | null>(null)
const detailModalVisible = ref(false)

// 分类选项
const TAB_OPTIONS: { key: TabType; name: string }[] = [
  { key: 'all', name: '全部' },
  { key: 'unread', name: '未读' },
  { key: 'activity', name: '活动' },
  { key: 'points', name: '积分' },
  { key: 'gift', name: '礼品' }
]

// 获取未读通知数量
const fetchUnreadCount = async () => {
  try {
    const res = await getUnreadNoticeCountApi()
    unreadCount.value = res || 0
  } catch (err) {
    console.warn('获取未读通知数失败:', err)
  }
}

// 筛选后用于展示的通知列表
const filteredNoticeList = computed(() => {
  if (activeTab.value === 'all' || activeTab.value === 'unread') return noticeList.value
  if (activeTab.value === 'activity') {
    return noticeList.value.filter(
      (n) =>
        n.type.startsWith('activity_') ||
        n.type === 'new_activity' ||
        n.type === 'waitlist_promoted'
    )
  }
  if (activeTab.value === 'points') {
    return noticeList.value.filter((n) => n.type.includes('points'))
  }
  if (activeTab.value === 'gift') {
    return noticeList.value.filter((n) => n.type.startsWith('gift_'))
  }
  return noticeList.value
})

// 分页拉取通知列表（支持后端 isRead 筛选，切换 Tab 时重置分页）
let noticeReqSeq = 0
const fetchNotices = async (reset = false) => {
  if (reset) {
    page.value = 1
    hasMore.value = true
  }
  if (!hasMore.value && !reset) return

  const seq = ++noticeReqSeq
  loading.value = true
  try {
    const isReadParam = activeTab.value === 'unread' ? 0 : undefined
    const res = await getMyNoticesApi({
      page: page.value,
      size: pageSize,
      isRead: isReadParam
    })
    // 切 Tab 与翻页并发时，晚到的旧响应不得污染当前列表
    if (seq !== noticeReqSeq) return

    const records = res?.records || []
    if (reset) {
      noticeList.value = records
    } else {
      noticeList.value = [...noticeList.value, ...records]
    }

    if (records.length < pageSize || (res?.total && noticeList.value.length >= res.total)) {
      hasMore.value = false
    } else {
      page.value++
    }
  } catch (err) {
    uni.showToast({ title: '加载通知失败', icon: 'none' })
  } finally {
    loading.value = false
    if (refreshing.value) {
      refreshing.value = false
      uni.stopPullDownRefresh()
    }
  }
}

// 切换标签栏（切换时重置分页向后端发起精准检索）
const switchTab = (tab: TabType) => {
  if (activeTab.value === tab) return
  activeTab.value = tab
  fetchNotices(true)
}

// 单条通知点击查看详情并标记已读
const handleNoticeClick = async (item: SysNoticeVO) => {
  if (item.isRead === 0) {
    try {
      const ok = await markNoticeAsReadApi(item.id)
      if (ok !== false) {
        item.isRead = 1
        if (unreadCount.value > 0) unreadCount.value--
      }
    } catch (err) {
      console.warn('标记已读失败:', err)
    }
  }

  detailNotice.value = item
  detailModalVisible.value = true
}

// 全部标记已读
const handleMarkAllRead = async () => {
  if (unreadCount.value === 0) {
    uni.showToast({ title: '暂无未读通知', icon: 'none' })
    return
  }
  uni.showModal({
    title: '全部已读确认',
    content: `确定将当前所有未读通知标记为已读吗？`,
    confirmColor: '#0E6A4E',
    success: async (res) => {
      if (res.confirm) {
        uni.showLoading({ title: '正在处理...' })
        try {
          const ok = await markAllNoticesAsReadApi()
          uni.hideLoading()
          if (ok === false) {
            uni.showToast({ title: '操作失败，请重试', icon: 'none' })
            return
          }
          uni.showToast({ title: '已全部标记为已读', icon: 'success' })
          unreadCount.value = 0
          noticeList.value.forEach((n) => {
            n.isRead = 1
          })
          // "未读"页签是服务端筛选，本地改 isRead 不会剔除条目，必须重拉
          if (activeTab.value === 'unread') {
            fetchNotices(true)
          }
        } catch (err) {
          uni.hideLoading()
          uni.showToast({ title: '操作失败', icon: 'none' })
        }
      }
    }
  })
}

// 删除通知
const handleDeleteNotice = (item: SysNoticeVO) => {
  uni.showModal({
    title: '删除提示',
    content: '确定要删除这条通知吗？删除后将不可撤回。',
    confirmColor: '#ef4444',
    success: async (res) => {
      if (res.confirm) {
        try {
          const ok = await deleteNoticeApi(item.id)
          if (ok === false) {
            uni.showToast({ title: '删除失败，请重试', icon: 'none' })
            return
          }
          uni.showToast({ title: '已删除', icon: 'none' })
          noticeList.value = noticeList.value.filter((n) => n.id !== item.id)
          if (item.isRead === 0 && unreadCount.value > 0) {
            unreadCount.value--
          }
          if (detailNotice.value?.id === item.id) {
            detailModalVisible.value = false
          }
        } catch (err) {
          uni.showToast({ title: '删除失败', icon: 'none' })
        }
      }
    }
  })
}

// 智能业务跳转
const handleActionJump = (item: SysNoticeVO) => {
  detailModalVisible.value = false

  // 1. 活动相关跳转 (new_activity, activity_card, waitlist_promoted)
  if (
    item.type.startsWith('activity_') ||
    item.type === 'new_activity' ||
    item.type === 'waitlist_promoted'
  ) {
    if (item.bizId) {
      uni.navigateTo({
        url: `/pages/activity/detail?id=${item.bizId}`
      })
    } else {
      uni.switchTab({
        url: '/pages/activity/index'
      })
    }
    return
  }

  // 2. 礼品兑换相关跳转
  if (item.type.startsWith('gift_')) {
    uni.navigateTo({
      url: '/pages/my/orders'
    })
    return
  }

  // 3. 积分变动相关跳转
  if (item.type.includes('points')) {
    uni.navigateTo({
      url: '/pages/my/points'
    })
    return
  }
}

// 业务跳转按钮文字解析
const getActionBtnText = (item: SysNoticeVO): string => {
  if (
    item.type.startsWith('activity_') ||
    item.type === 'new_activity' ||
    item.type === 'waitlist_promoted'
  ) {
    return '查看活动'
  }
  if (item.type.startsWith('gift_')) {
    return '查看提货码'
  }
  if (item.type.includes('points')) {
    return '查看积分账单'
  }
  return ''
}

// 通知类型徽章样式与图标配置
const getTypeConfig = (type?: string) => {
  switch (type) {
    case 'points_adjusted':
      return { label: '积分调账', badgeClass: 'badge-orange', icon: 'coins' }
    case 'activity_checkin_reward':
      return { label: '打卡奖励', badgeClass: 'badge-green', icon: 'target' }
    case 'activity_card':
      return { label: '活动出勤', badgeClass: 'badge-green', icon: 'map-pin' }
    case 'new_activity':
      return { label: '新活动发布', badgeClass: 'badge-blue', icon: 'megaphone' }
    case 'waitlist_promoted':
      return { label: '候补转正', badgeClass: 'badge-teal', icon: 'zap' }
    case 'gift_exchange':
      return { label: '礼品兑换', badgeClass: 'badge-purple', icon: 'gift' }
    case 'gift_send':
      return { label: '提货就绪', badgeClass: 'badge-purple', icon: 'package' }
    default:
      return { label: '系统通知', badgeClass: 'badge-default', icon: 'bell' }
  }
}

// 友好时间格式化
const formatTime = (timeStr?: string) => {
  if (!timeStr) return ''
  // 后端统一序列化为 "yyyy-MM-dd HH:mm:ss"（空格分隔），iOS/小程序引擎解析非 ISO 串会得到 Invalid Date
  const date = new Date(timeStr.replace(' ', 'T'))
  if (isNaN(date.getTime())) return timeStr

  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffMinutes = Math.floor(diffMs / 60000)
  const diffHours = Math.floor(diffMs / 3600000)

  if (diffMinutes < 1) return '刚刚'
  if (diffMinutes < 60) return `${diffMinutes}分钟前`
  if (diffHours < 24 && now.getDate() === date.getDate()) {
    const hours = String(date.getHours()).padStart(2, '0')
    const minutes = String(date.getMinutes()).padStart(2, '0')
    return `今天 ${hours}:${minutes}`
  }

  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${month}-${day} ${hours}:${minutes}`
}

onShow(() => {
  fetchUnreadCount()
  fetchNotices(true)
})

onPullDownRefresh(() => {
  refreshing.value = true
  fetchUnreadCount()
  fetchNotices(true)
})

onReachBottom(() => {
  if (!loading.value && hasMore.value) {
    fetchNotices(false)
  }
})
</script>

<template>
  <view class="notice-center-page">
    <!-- 顶部分类栏 -->
    <view class="top-nav-bar">
      <view class="tab-scroll-outer">
        <scroll-view class="tab-scroll-wrap" scroll-x :show-scrollbar="false">
          <view class="tab-track">
            <view
              v-for="tab in TAB_OPTIONS"
              :key="tab.key"
              class="tab-tab"
              :class="{ active: activeTab === tab.key }"
              @click="switchTab(tab.key)"
            >
              <text>{{ tab.name }}</text>
              <text
                v-if="tab.key === 'unread' && unreadCount > 0"
                class="tab-badge"
              >
                {{ unreadCount > 99 ? '99+' : unreadCount }}
              </text>
            </view>
          </view>
        </scroll-view>
      </view>

      <view class="action-bar-right" @click="handleMarkAllRead">
        <text class="action-btn-text">全部已读</text>
      </view>
    </view>

    <!-- 消息列表 -->
    <view class="notice-list-container">
      <view
        v-for="item in filteredNoticeList"
        :key="item.id"
        class="notice-card"
        :class="{ unread: item.isRead === 0 }"
        @click="handleNoticeClick(item)"
      >
        <view class="card-header">
          <view class="header-left">
            <view v-if="item.isRead === 0" class="unread-dot"></view>
            <view class="type-tag">
              <app-icon :name="getTypeConfig(item.type).icon" :size="26" color="#A2A8B0" />
              <text class="type-name">{{ item.typeName || getTypeConfig(item.type).label }}</text>
            </view>
            <text class="notice-time">{{ formatTime(item.createTime) }}</text>
          </view>
        </view>

        <view class="notice-title" :class="{ strong: item.isRead === 0 }">{{ item.title }}</view>
        <view class="notice-body">{{ item.content }}</view>

        <view class="card-footer">
          <text v-if="item.isRead === 0" class="status-tip unread">未读</text>
          <text v-else class="status-tip read">已读</text>

          <view class="footer-actions">
            <view
              v-if="getActionBtnText(item)"
              class="action-link-btn"
              @click.stop="handleActionJump(item)"
            >
              <text class="action-link-text">{{ getActionBtnText(item) }}</text>
              <app-icon name="chevron-right" :size="20" color="#0E6A4E" />
            </view>

            <view class="delete-btn" @click.stop="handleDeleteNotice(item)">
              <text class="delete-text">删除</text>
            </view>
          </view>
        </view>
      </view>

      <!-- 空状态 -->
      <app-empty
        v-if="!loading && filteredNoticeList.length === 0"
        icon="bell"
        :title="activeTab === 'unread' ? '暂无未读通知' : '暂无通知'"
        desc="活动报名、打卡、积分与提货动态将在这里送达"
      />

      <view v-if="filteredNoticeList.length > 0" class="loading-footer">
        <text v-if="loading" class="loading-text">正在加载...</text>
        <text v-else-if="!hasMore" class="loading-text">已加载全部通知</text>
      </view>
    </view>

    <!-- 通知详情弹窗 -->
    <view v-if="detailModalVisible && detailNotice" class="modal-mask" @click="detailModalVisible = false">
      <view class="modal-card" @click.stop>
        <view class="modal-header">
          <text class="modal-type">{{ detailNotice.typeName || getTypeConfig(detailNotice.type).label }}</text>
          <text class="modal-close-x" @click="detailModalVisible = false">×</text>
        </view>
        <text class="modal-title">{{ detailNotice.title }}</text>
        <text class="modal-time">{{ detailNotice.createTime?.replace('T', ' ').substring(0, 16) }}</text>

        <view class="modal-content">{{ detailNotice.content }}</view>

        <view class="modal-footer">
          <button
            v-if="getActionBtnText(detailNotice)"
            class="modal-btn-primary"
            @click="handleActionJump(detailNotice)"
          >
            {{ getActionBtnText(detailNotice) }}
          </button>
          <button class="modal-btn-default" @click="detailModalVisible = false">
            关闭
          </button>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.notice-center-page {
  min-height: 100vh;
  background-color: #F5F3EE;
  padding-bottom: 50rpx;
}

/* ============ 顶部导航 ============ */
.top-nav-bar {
  position: sticky;
  top: var(--window-top, 0);
  z-index: 60;
  background-color: #F5F3EE;
  padding: 4rpx 32rpx 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.tab-scroll-outer {
  position: relative;
  flex: 1;
  min-width: 0;
  margin-right: 20rpx;
}

.tab-scroll-outer::after {
  content: '';
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 40rpx;
  background: linear-gradient(to right, rgba(245, 243, 238, 0), #F5F3EE);
  pointer-events: none;
}

.tab-scroll-wrap {
  white-space: nowrap;
}

.tab-track {
  display: inline-flex;
  gap: 40rpx;
  padding-right: 40rpx;
}

.tab-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6rpx;
  padding: 14rpx 0 18rpx;
  font-size: 27rpx;
  color: #7A818B;
  font-weight: 500;
}

.tab-tab.active {
  color: #1D2129;
  font-weight: 700;
}

.tab-tab.active::after {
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

.tab-badge {
  color: #0E6A4E;
  font-size: 19rpx;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.action-bar-right {
  flex-shrink: 0;
  padding: 8rpx 0;
}

.action-btn-text {
  font-size: 24rpx;
  color: #7A818B;
}

.action-btn-text:active {
  color: #0E6A4E;
}

/* ============ 消息列表 ============ */
.notice-list-container {
  padding: 12rpx 32rpx;
}

.notice-card {
  background-color: #FFFFFF;
  border-radius: 22rpx;
  border: 1rpx solid #ECE9E2;
  padding: 26rpx 28rpx 20rpx;
  margin-bottom: 20rpx;
  transition: transform 0.15s ease;
}

.notice-card:active {
  transform: scale(0.994);
}

.notice-card.unread {
  border-color: #DCE9E3;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12rpx;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12rpx;
  flex: 1;
  min-width: 0;
}

.unread-dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
  background-color: #0E6A4E;
  flex-shrink: 0;
}

.type-tag {
  display: inline-flex;
  align-items: center;
  gap: 6rpx;
  flex-shrink: 0;
}

.type-name {
  font-size: 21rpx;
  color: #8A9099;
}

.notice-time {
  font-size: 20rpx;
  color: #B4B9C0;
  flex-shrink: 0;
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}

.notice-title {
  font-size: 28rpx;
  font-weight: 500;
  color: #4A5058;
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.notice-title.strong {
  font-weight: 600;
  color: #1D2129;
}

.notice-body {
  font-size: 24rpx;
  color: #7A818B;
  line-height: 1.65;
  margin-top: 8rpx;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
}

.card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1rpx solid #F5F2EB;
  margin-top: 18rpx;
  padding-top: 16rpx;
}

.status-tip {
  font-size: 20rpx;
}

.status-tip.unread {
  color: #0E6A4E;
  font-weight: 500;
}

.status-tip.read {
  color: #B4B9C0;
}

.footer-actions {
  display: flex;
  align-items: center;
  gap: 24rpx;
}

.action-link-btn {
  display: inline-flex;
  align-items: center;
  gap: 2rpx;
}

.action-link-text {
  font-size: 22rpx;
  color: #0E6A4E;
  font-weight: 500;
}

.delete-btn {
  padding: 4rpx 0;
}

.delete-text {
  font-size: 22rpx;
  color: #B4B9C0;
}

.delete-text:active {
  color: #B23B33;
}

.loading-footer {
  text-align: center;
  padding: 28rpx 0;
}

.loading-text {
  font-size: 21rpx;
  color: #B4B9C0;
}

/* ============ 详情弹窗 ============ */
.modal-mask {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 999;
  background-color: rgba(17, 20, 24, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40rpx;
}

.modal-card {
  width: 100%;
  max-width: 620rpx;
  background-color: #FFFFFF;
  border-radius: 28rpx;
  padding: 36rpx;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6rpx;
}

.modal-type {
  font-size: 21rpx;
  color: #8A9099;
}

.modal-close-x {
  font-size: 44rpx;
  line-height: 1;
  color: #B4B9C0;
  padding: 0 8rpx;
}

.modal-title {
  display: block;
  font-size: 33rpx;
  font-weight: 700;
  color: #1D2129;
  line-height: 1.45;
}

.modal-time {
  display: block;
  font-size: 21rpx;
  color: #A2A8B0;
  margin-top: 10rpx;
}

.modal-content {
  font-size: 27rpx;
  color: #4A5058;
  line-height: 1.7;
  margin: 24rpx 0 34rpx;
  white-space: pre-wrap;
  max-height: 50vh;
  overflow-y: auto;
}

.modal-footer {
  display: flex;
  flex-direction: column;
  gap: 14rpx;
}

.modal-btn-primary {
  background-color: #0E6A4E;
  color: #FFFFFF;
  font-size: 27rpx;
  font-weight: 600;
  border-radius: 16rpx;
  height: 84rpx;
  line-height: 84rpx;
  border: none;
  margin: 0;
}

.modal-btn-primary::after {
  border: none;
}

.modal-btn-default {
  background-color: #F5F3EE;
  color: #4A5058;
  font-size: 27rpx;
  border-radius: 16rpx;
  height: 84rpx;
  line-height: 84rpx;
  border: none;
  margin: 0;
}

.modal-btn-default::after {
  border: none;
}
</style>
