<script setup lang="ts">
import { ref, computed } from 'vue'
import { onPullDownRefresh, onReachBottom, onShow } from '@dcloudio/uni-app'
import { useUserStore } from '@/stores'
import { storeToRefs } from 'pinia'
import { getGiftListApi, type GiftItem } from '@/api/gift'
import { resolveImageUrl } from '@/utils/image'

const userStore = useUserStore()
const { userInfo } = storeToRefs(userStore)

const currentTab = ref<'ALL' | 'AFFORDABLE' | 'FEATURED'>('ALL')
const loading = ref(false)
const giftList = ref<GiftItem[]>([])
const page = ref(1)
const pageSize = 12
const hasMore = ref(true)

const currentPoints = computed(() => userInfo.value.currentPoints || 0)

const fetchGifts = async (reset = false) => {
  if (loading.value) return
  if (reset) {
    page.value = 1
    hasMore.value = true
  }
  if (!hasMore.value) return

  loading.value = true
  try {
    const res: any = await getGiftListApi({ status: 1, page: page.value, size: pageSize })
    const list: GiftItem[] = res?.records || (Array.isArray(res) ? res : [])
    if (reset) {
      giftList.value = list
    } else {
      giftList.value = [...giftList.value, ...list]
    }
    hasMore.value = list.length >= pageSize
    if (hasMore.value) {
      page.value++
    }
  } catch (err: any) {
    uni.showToast({ title: err.message || '获取礼品失败', icon: 'none' })
  } finally {
    loading.value = false
    uni.stopPullDownRefresh()
  }
}

const filteredGifts = computed(() => {
  const points = currentPoints.value
  if (currentTab.value === 'AFFORDABLE') {
    return giftList.value.filter(g => g.stock > 0 && g.pointsCost <= points)
  }
  if (currentTab.value === 'FEATURED') {
    // 推荐库存充裕或高价值礼品
    return giftList.value.filter(g => g.stock > 5)
  }
  return giftList.value
})

const handleTabChange = (tab: 'ALL' | 'AFFORDABLE' | 'FEATURED') => {
  currentTab.value = tab
}

const goToDetail = (id: number) => {
  uni.navigateTo({
    url: `/pages/gift/detail?id=${id}`
  })
}

const goToOrders = () => {
  uni.navigateTo({
    url: '/pages/my/orders'
  })
}

const goToRank = () => {
  uni.switchTab({
    url: '/pages/rank/index'
  })
}

onPullDownRefresh(() => {
  fetchGifts(true)
})

onReachBottom(() => {
  if (!loading.value && hasMore.value) {
    fetchGifts(false)
  }
})

onShow(() => {
  fetchGifts(true)
})
</script>

<template>
  <view class="gift-mall-container">
    <!-- 积分余额卡 -->
    <view class="balance-card">
      <view class="balance-main">
        <text class="balance-label">可用积分</text>
        <view class="balance-value">
          <text class="balance-num">{{ currentPoints }}</text>
          <text class="balance-unit">分</text>
        </view>
      </view>

      <view class="balance-side">
        <view class="side-link" @click="goToRank">
          <text>积分光荣榜</text>
          <app-icon name="chevron-right" :size="22" color="#9AA1AB" />
        </view>
        <view class="side-divider" />
        <view class="side-link" @click="goToOrders">
          <text>兑换记录</text>
          <app-icon name="chevron-right" :size="22" color="#9AA1AB" />
        </view>
      </view>
    </view>

    <!-- 筛选下划线栏 -->
    <view class="filter-bar">
      <view
        class="filter-tab"
        :class="{ active: currentTab === 'ALL' }"
        @click="handleTabChange('ALL')"
      >
        全部商品
      </view>
      <view
        class="filter-tab"
        :class="{ active: currentTab === 'AFFORDABLE' }"
        @click="handleTabChange('AFFORDABLE')"
      >
        我能兑换
      </view>
      <view
        class="filter-tab"
        :class="{ active: currentTab === 'FEATURED' }"
        @click="handleTabChange('FEATURED')"
      >
        库存充足
      </view>
    </view>

    <!-- 礼品双列网格 -->
    <view class="gift-grid">
      <view
        v-for="item in filteredGifts"
        :key="item.id"
        class="gift-item-card"
        @click="goToDetail(item.id)"
      >
        <view class="gift-thumb-box">
          <image
            v-if="item.image"
            :src="resolveImageUrl(item.image)"
            mode="aspectFill"
            class="thumb-img"
          />
          <view v-else class="thumb-placeholder">
            <app-icon name="gift" :size="56" color="#B4B9C0" stroke-width="1.4" />
          </view>
          <view v-if="item.stock <= 0" class="out-of-stock-mask">
            已兑罄
          </view>
        </view>

        <view class="gift-item-body">
          <view class="gift-item-title">{{ item.name }}</view>
          <view class="gift-pts-row">
            <text class="pts-number">{{ item.pointsCost }}</text>
            <text class="pts-unit">积分</text>
          </view>
          <view class="gift-sub-row">
            <text class="stock-text">余 {{ item.stock }}</text>
            <text
              :class="[
                'afford-status',
                item.stock <= 0
                  ? 'empty'
                  : item.pointsCost <= currentPoints
                  ? 'can'
                  : 'cannot'
              ]"
            >
              {{
                item.stock <= 0
                  ? '已兑罄'
                  : item.pointsCost <= currentPoints
                  ? '可兑换'
                  : '积分不足'
              }}
            </text>
          </view>
        </view>
      </view>
    </view>

    <!-- 空状态 -->
    <app-empty
      v-if="!loading && filteredGifts.length === 0"
      icon="shopping-bag"
      title="当前暂无可兑换的礼品"
      desc="礼品会不定期补货，稍后再来看看"
    />

    <!-- 分页加载提示 -->
    <view v-if="filteredGifts.length > 0" class="load-more-status">
      <text v-if="loading" class="status-text">正在加载...</text>
      <text v-else-if="!hasMore" class="status-text">没有更多了</text>
      <text v-else class="status-text" @click="fetchGifts(false)">上滑加载更多</text>
    </view>
  </view>
</template>

<style scoped>
.gift-mall-container {
  min-height: 100vh;
  background-color: #F5F3EE;
  padding-bottom: 40rpx;
}

/* ============ 余额卡 ============ */
.balance-card {
  margin: 24rpx 32rpx 8rpx;
  background-color: #FFFFFF;
  border: 1rpx solid #ECE9E2;
  border-radius: 24rpx;
  padding: 30rpx 32rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.balance-label {
  font-size: 22rpx;
  color: #8A9099;
  letter-spacing: 0.5rpx;
}

.balance-value {
  display: flex;
  align-items: baseline;
  gap: 8rpx;
  margin-top: 8rpx;
}

.balance-num {
  font-size: 60rpx;
  font-weight: 700;
  color: #1D2129;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  letter-spacing: -1rpx;
}

.balance-unit {
  font-size: 24rpx;
  color: #8A9099;
}

.balance-side {
  display: flex;
  flex-direction: column;
  gap: 14rpx;
  padding-left: 28rpx;
  border-left: 1rpx solid #F1EEE7;
}

.side-link {
  display: flex;
  align-items: center;
  gap: 4rpx;
  font-size: 24rpx;
  color: #4A5058;
  white-space: nowrap;
}

.side-link:active {
  color: #0E6A4E;
}

.side-divider {
  height: 1rpx;
  background-color: #F1EEE7;
}

/* ============ 筛选栏 ============ */
.filter-bar {
  display: flex;
  gap: 44rpx;
  padding: 20rpx 32rpx 0;
}

.filter-tab {
  position: relative;
  padding: 12rpx 0 18rpx;
  font-size: 27rpx;
  color: #7A818B;
  font-weight: 500;
}

.filter-tab.active {
  color: #1D2129;
  font-weight: 700;
}

.filter-tab.active::after {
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

/* ============ 礼品网格 ============ */
.gift-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 20rpx;
  padding: 16rpx 32rpx 8rpx;
}

.gift-item-card {
  background-color: #FFFFFF;
  border-radius: 22rpx;
  border: 1rpx solid #ECE9E2;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.gift-item-card:active {
  transform: scale(0.99);
}

.gift-thumb-box {
  height: 236rpx;
  background-color: #F7F5F0;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}

.thumb-img {
  width: 100%;
  height: 100%;
}

.thumb-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
}

.out-of-stock-mask {
  position: absolute;
  inset: 0;
  background: rgba(29, 33, 41, 0.42);
  color: #FFFFFF;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 26rpx;
  font-weight: 500;
  letter-spacing: 2rpx;
}

.gift-item-body {
  padding: 18rpx 20rpx 20rpx;
  display: flex;
  flex-direction: column;
  flex: 1;
}

.gift-item-title {
  font-size: 26rpx;
  font-weight: 600;
  color: #1D2129;
  line-height: 1.45;
  margin-bottom: 12rpx;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  height: 76rpx;
}

.gift-pts-row {
  display: flex;
  align-items: baseline;
  gap: 4rpx;
  margin-top: auto;
}

.pts-number {
  font-size: 34rpx;
  font-weight: 700;
  color: #A06A17;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}

.pts-unit {
  font-size: 20rpx;
  color: #8A9099;
}

.gift-sub-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 21rpx;
  margin-top: 10rpx;
}

.stock-text {
  color: #9AA1AB;
  font-variant-numeric: tabular-nums;
}

.afford-status.can {
  color: #0E6A4E;
}

.afford-status.cannot {
  color: #9AA1AB;
}

.afford-status.empty {
  color: #B23B33;
}

/* ============ 加载状态 ============ */
.load-more-status {
  padding: 28rpx 0 24rpx;
  text-align: center;
}

.status-text {
  font-size: 22rpx;
  color: #A2A8B0;
}
</style>
