<script setup lang="ts">
import { ref } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { useUserStore } from '@/stores'
import { storeToRefs } from 'pinia'
import {
  getScoreBalanceApi,
  getPointRecordsApi,
  type StudentScoreBalanceVO,
  type StudentPointRecordVO
} from '@/api/point'

const userStore = useUserStore()
const { userInfo } = storeToRefs(userStore)

const currentTab = ref<number | undefined>(undefined) // undefined = 全部, 100 = 收入(+), 200 = 支出(-)
const loading = ref(false)
const balanceData = ref<StudentScoreBalanceVO>({
  currentPoints: userInfo.value.currentPoints || 0,
  totalPoints: userInfo.value.totalPoints || 0,
  rank: undefined
})
const recordsList = ref<StudentPointRecordVO[]>([])

const fetchBalanceAndRecords = async () => {
  loading.value = true
  try {
    const [balanceRes, recordsRes] = await Promise.all([
      getScoreBalanceApi(),
      getPointRecordsApi({ page: 1, size: 50, type: currentTab.value })
    ])
    balanceData.value = balanceRes
    recordsList.value = recordsRes?.records || []
  } catch (err: any) {
    uni.showToast({ title: err.message || '获取明细失败', icon: 'none' })
  } finally {
    loading.value = false
    uni.stopPullDownRefresh()
  }
}

const handleTabChange = (typeVal: number | undefined) => {
  currentTab.value = typeVal
  fetchBalanceAndRecords()
}

onPullDownRefresh(() => {
  fetchBalanceAndRecords()
})

onShow(() => {
  fetchBalanceAndRecords()
})
</script>

<template>
  <view class="my-points-page">
    <!-- 积分看板 -->
    <view class="pts-balance-card">
      <view class="pts-board-col">
        <text class="pts-board-label">可用积分</text>
        <text class="pts-board-num">{{ balanceData.currentPoints }}</text>
        <text class="pts-board-sub">用于商城礼品兑换</text>
      </view>

      <view class="pts-board-divider" />

      <view class="pts-board-col">
        <text class="pts-board-label">历史累计</text>
        <text class="pts-board-num">{{ balanceData.totalPoints }}</text>
        <text class="pts-board-sub">{{ balanceData.rank ? `全校排名第 ${balanceData.rank} 名` : '暂未上榜' }}</text>
      </view>
    </view>

    <!-- 筛选栏 -->
    <view class="pts-filter-strip">
      <view
        :class="['pts-tab', currentTab === undefined ? 'active' : '']"
        @click="handleTabChange(undefined)"
      >
        全部
      </view>
      <view
        :class="['pts-tab', currentTab === 100 ? 'active' : '']"
        @click="handleTabChange(100)"
      >
        收入
      </view>
      <view
        :class="['pts-tab', currentTab === 200 ? 'active' : '']"
        @click="handleTabChange(200)"
      >
        支出
      </view>
    </view>

    <!-- 流水列表 -->
    <view class="pts-timeline-wrap">
      <view class="pts-list-card" v-if="recordsList.length > 0">
        <view
          v-for="r in recordsList"
          :key="r.id"
          class="pts-record-row"
        >
          <view class="pts-info-box">
            <view class="pts-title">{{ r.description }}</view>
            <view class="pts-meta">
              {{ r.createTime }} · {{ r.recordNo }}
            </view>
          </view>

          <view class="pts-val-box">
            <view :class="['pts-val-num', r.changePoints > 0 ? 'plus' : 'minus']">
              {{ r.changePoints > 0 ? '+' : '' }}{{ r.changePoints }}
            </view>
            <view class="pts-after-bal">余 {{ r.afterPoints }}</view>
          </view>
        </view>
      </view>

      <app-empty
        v-if="!loading && recordsList.length === 0"
        icon="coins"
        title="暂无积分明细"
        desc="参与活动打卡后，积分变动会记录在这里"
      />
    </view>
  </view>
</template>

<style scoped>
.my-points-page {
  min-height: 100vh;
  background-color: #F5F3EE;
  padding-bottom: 40rpx;
}

/* ============ 积分看板 ============ */
.pts-balance-card {
  margin: 24rpx 32rpx 0;
  background-color: #FFFFFF;
  border: 1rpx solid #ECE9E2;
  border-radius: 24rpx;
  padding: 32rpx 10rpx;
  display: flex;
  align-items: stretch;
}

.pts-board-col {
  flex: 1;
  padding: 0 28rpx;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.pts-board-divider {
  width: 1rpx;
  background-color: #F1EEE7;
  margin: 6rpx 0;
}

.pts-board-label {
  font-size: 22rpx;
  color: #8A9099;
}

.pts-board-num {
  font-size: 54rpx;
  font-weight: 700;
  color: #1D2129;
  line-height: 1.2;
  margin: 10rpx 0 8rpx;
  font-variant-numeric: tabular-nums;
  letter-spacing: -1rpx;
}

.pts-board-sub {
  font-size: 20rpx;
  color: #A2A8B0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ============ 筛选栏 ============ */
.pts-filter-strip {
  display: flex;
  gap: 48rpx;
  padding: 20rpx 32rpx 0;
}

.pts-tab {
  position: relative;
  padding: 12rpx 0 18rpx;
  font-size: 27rpx;
  font-weight: 500;
  color: #7A818B;
}

.pts-tab.active {
  color: #1D2129;
  font-weight: 700;
}

.pts-tab.active::after {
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

/* ============ 流水列表 ============ */
.pts-timeline-wrap {
  padding: 16rpx 32rpx;
}

.pts-list-card {
  background-color: #FFFFFF;
  border: 1rpx solid #ECE9E2;
  border-radius: 22rpx;
  padding: 0 28rpx;
}

.pts-record-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 26rpx 0;
  border-bottom: 1rpx solid #F5F2EB;
}

.pts-record-row:last-child {
  border-bottom: none;
}

.pts-info-box {
  flex: 1;
  min-width: 0;
  padding-right: 24rpx;
}

.pts-title {
  font-weight: 500;
  color: #1D2129;
  font-size: 26rpx;
  line-height: 1.45;
  margin-bottom: 6rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pts-meta {
  font-size: 20rpx;
  color: #A2A8B0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pts-val-box {
  text-align: right;
  flex-shrink: 0;
}

.pts-val-num {
  font-size: 30rpx;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.pts-val-num.plus {
  color: #0E6A4E;
}

.pts-val-num.minus {
  color: #B23B33;
}

.pts-after-bal {
  font-size: 19rpx;
  color: #A2A8B0;
  margin-top: 4rpx;
  font-variant-numeric: tabular-nums;
}
</style>
