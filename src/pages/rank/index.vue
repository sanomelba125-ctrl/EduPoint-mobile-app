<script setup lang="ts">
import { ref, computed } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { useUserStore } from '@/stores'
import { storeToRefs } from 'pinia'
import {
  getLeaderboardApi,
  type RankStudentVO,
  type StudentRankResultVO
} from '@/api/point'

const userStore = useUserStore()
const { userInfo, isLoggedIn } = storeToRefs(userStore)

const loading = ref(false)
const rankData = ref<StudentRankResultVO>({
  records: [],
  total: 0
})

const fetchRank = async () => {
  loading.value = true
  try {
    const res = await getLeaderboardApi({ page: 1, size: 50 })
    rankData.value = res
  } catch (err: any) {
    uni.showToast({ title: err.message || '获取排行榜失败', icon: 'none' })
  } finally {
    loading.value = false
    uni.stopPullDownRefresh()
  }
}

// 提取前三名
const topFirst = computed<RankStudentVO | null>(() => {
  return rankData.value.records.length > 0 ? rankData.value.records[0] : null
})

const topSecond = computed<RankStudentVO | null>(() => {
  return rankData.value.records.length > 1 ? rankData.value.records[1] : null
})

const topThird = computed<RankStudentVO | null>(() => {
  return rankData.value.records.length > 2 ? rankData.value.records[2] : null
})

// 第 4 名及后续列表
const remainingRecords = computed<RankStudentVO[]>(() => {
  return rankData.value.records.length > 3 ? rankData.value.records.slice(3) : []
})

// 本人位次数据
const myRankInfo = computed(() => {
  return rankData.value.myRank || {
    rank: userInfo.value.currentPoints ? 1 : 0,
    name: userInfo.value.name || '我',
    totalPoints: userInfo.value.totalPoints || 0
  }
})

const diffToPrev = computed(() => rankData.value.diffToPrevious || 0)
const prevName = computed(() => rankData.value.previousStudentName || '')

// 点击吸底栏跳转逻辑
const handleStickyBarClick = () => {
  if (!isLoggedIn.value) {
    uni.navigateTo({ url: '/pages/login/index' })
  } else {
    uni.navigateTo({ url: '/pages/my/points' })
  }
}

onPullDownRefresh(() => {
  fetchRank()
})

onShow(() => {
  fetchRank()
})
</script>

<template>
  <view class="rank-page-wrap">
    <!-- 顶部说明 -->
    <view class="rank-intro">
      按历史累计总积分排名 · 兑换礼品不扣减排名
    </view>

    <!-- 前三名领奖台 -->
    <view v-if="rankData.records.length > 0" class="podium-card">
      <view class="podium-wrap">
        <!-- 亚军 -->
        <view v-if="topSecond" class="podium-col col-second">
          <view class="podium-avatar-box">
            <text class="avatar-letter">{{ topSecond.name ? topSecond.name.charAt(0) : '2' }}</text>
          </view>
          <view class="podium-name">{{ topSecond.name }}</view>
          <view class="podium-pts">{{ topSecond.totalPoints }}</view>
          <view class="podium-base">
            <text class="base-num">2</text>
            <text class="base-dept">{{ topSecond.college || '本校院系' }}</text>
          </view>
        </view>

        <!-- 冠军 -->
        <view v-if="topFirst" class="podium-col col-first">
          <view class="podium-avatar-box">
            <app-icon name="crown" :size="40" color="#C9A15C" class="crown-badge" stroke-width="1.8" />
            <text class="avatar-letter">{{ topFirst.name ? topFirst.name.charAt(0) : '1' }}</text>
          </view>
          <view class="podium-name">{{ topFirst.name }}</view>
          <view class="podium-pts gold-pts">{{ topFirst.totalPoints }}</view>
          <view class="podium-base">
            <text class="base-num">1</text>
            <text class="base-dept">{{ topFirst.college || '本校院系' }}</text>
          </view>
        </view>

        <!-- 季军 -->
        <view v-if="topThird" class="podium-col col-third">
          <view class="podium-avatar-box">
            <text class="avatar-letter">{{ topThird.name ? topThird.name.charAt(0) : '3' }}</text>
          </view>
          <view class="podium-name">{{ topThird.name }}</view>
          <view class="podium-pts">{{ topThird.totalPoints }}</view>
          <view class="podium-base">
            <text class="base-num">3</text>
            <text class="base-dept">{{ topThird.college || '本校院系' }}</text>
          </view>
        </view>
      </view>
    </view>

    <!-- 4 名以后列表 -->
    <view class="rank-list-sheet">
      <view class="list-header-row">
        <text>名次 · 同学</text>
        <text>累计积分</text>
      </view>

      <view
        v-for="item in remainingRecords"
        :key="item.studentId"
        :class="['rank-row-item', item.isMe ? 'is-me-highlight' : '']"
      >
        <view class="rank-num-badge">{{ item.rank }}</view>
        <view :class="['rank-user-avatar', item.isMe ? 'avatar-me' : '']">
          {{ item.name ? item.name.charAt(0) : '生' }}
        </view>
        <view class="rank-user-details">
          <view class="rank-user-name">
            {{ item.name }}
            <text v-if="item.isMe" class="me-tag">本人</text>
          </view>
          <view class="rank-user-dept">
            {{ item.college || '学工部' }}
            <text v-if="item.className"> · {{ item.className }}</text>
          </view>
        </view>
        <view class="rank-points-val">
          {{ item.totalPoints }}<text class="pts-unit-txt">分</text>
        </view>
      </view>

      <view v-if="!loading && remainingRecords.length === 0 && rankData.records.length <= 3" class="no-more-txt">
        已展示全部上榜同学
      </view>
    </view>

    <!-- 底部吸底栏：我的全校位次 -->
    <view class="my-sticky-rank" @tap="handleStickyBarClick">
      <template v-if="isLoggedIn">
        <view class="sticky-left">
          <view :class="['rank-pill', myRankInfo.rank === 1 ? 'pill-gold' : myRankInfo.rank === 2 ? 'pill-silver' : myRankInfo.rank === 3 ? 'pill-bronze' : 'pill-brand']">
            <app-icon v-if="myRankInfo.rank === 1" name="crown" :size="22" color="#8C5E14" />
            第 {{ myRankInfo.rank > 0 ? myRankInfo.rank : '-' }} 名
          </view>
          <view class="sticky-text-col">
            <view class="my-name-row">
              <text class="my-name-txt">{{ myRankInfo.name || userInfo.name }}</text>
              <text class="me-tag-pill">本人</text>
            </view>
            <view class="my-sub-txt">
              <template v-if="myRankInfo.rank === 1">
                <app-icon name="sparkles" :size="20" color="#0E6A4E" />
                <text>稳居全校积分榜首</text>
              </template>
              <template v-else-if="diffToPrev > 0 && prevName">
                <app-icon name="flame" :size="20" color="#A06A17" />
                <text>距 {{ prevName }} 还差 {{ diffToPrev }} 分</text>
              </template>
              <template v-else>
                <text>参与活动打卡，提升积分排名</text>
              </template>
            </view>
          </view>
        </view>

        <view class="sticky-right">
          <view class="pts-box">
            <text class="my-pts-num">{{ myRankInfo.totalPoints }}</text>
            <text class="my-pts-unit">积分</text>
          </view>
          <text class="detail-arrow">明细</text>
          <app-icon name="chevron-right" :size="22" color="#B4B9C0" />
        </view>
      </template>

      <!-- 未登录引导 -->
      <template v-else>
        <view class="sticky-left unlogged-box">
          <view class="unlogged-icon">
            <app-icon name="lock" :size="30" color="#8A9099" />
          </view>
          <view class="sticky-text-col">
            <view class="my-name-txt">尚未登录学号</view>
            <view class="my-sub-txt">登录后查看我的全校位次</view>
          </view>
        </view>
        <view class="sticky-right">
          <view class="login-action-btn">去登录</view>
        </view>
      </template>
    </view>
  </view>
</template>

<style scoped>
.rank-page-wrap {
  min-height: 100vh;
  background-color: #F5F3EE;
  padding-bottom: calc(150rpx + var(--window-bottom, 50px) + env(safe-area-inset-bottom, 0px));
  box-sizing: border-box;
}

.rank-intro {
  padding: 20rpx 32rpx 0;
  font-size: 22rpx;
  color: #8A9099;
  letter-spacing: 0.5rpx;
}

/* ============ 领奖台 ============ */
.podium-card {
  margin: 20rpx 32rpx 0;
  background-color: #FFFFFF;
  border: 1rpx solid #ECE9E2;
  border-radius: 24rpx;
  padding: 52rpx 28rpx 0;
  overflow: hidden;
}

.podium-wrap {
  display: flex;
  justify-content: center;
  align-items: flex-end;
  gap: 20rpx;
}

.podium-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex: 1;
  min-width: 0;
}

.podium-avatar-box {
  width: 92rpx;
  height: 92rpx;
  border-radius: 50%;
  background-color: #F1EFE9;
  color: #5C6470;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}

.avatar-letter {
  font-size: 32rpx;
  font-weight: 600;
}

.col-first .podium-avatar-box {
  width: 116rpx;
  height: 116rpx;
  background-color: #F6EFDF;
  color: #8C5E14;
  box-shadow: 0 0 0 3rpx #E4D2AC;
}

.col-first .avatar-letter {
  font-size: 40rpx;
}

.crown-badge {
  position: absolute;
  top: -40rpx;
  left: 50%;
  transform: translateX(-50%);
}

.podium-name {
  font-size: 26rpx;
  font-weight: 600;
  margin-top: 16rpx;
  color: #1D2129;
  max-width: 180rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.podium-pts {
  font-size: 22rpx;
  color: #7A818B;
  margin-top: 4rpx;
  font-variant-numeric: tabular-nums;
}

.gold-pts {
  color: #A06A17;
  font-weight: 700;
}

.podium-base {
  width: 100%;
  background-color: #F5F2EB;
  border-radius: 14rpx 14rpx 0 0;
  margin-top: 18rpx;
  padding: 12rpx 8rpx;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.col-first .podium-base {
  min-height: 128rpx;
  background-color: #F6EFDF;
}

.col-second .podium-base {
  min-height: 100rpx;
}

.col-third .podium-base {
  min-height: 80rpx;
}

.base-num {
  font-size: 30rpx;
  font-weight: 700;
  color: #B4B9C0;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.col-first .base-num {
  font-size: 38rpx;
  color: #C9A15C;
}

.base-dept {
  width: 100%;
  margin-top: 4rpx;
  font-size: 18rpx;
  color: #9AA1AB;
  text-align: center;
  line-height: 1.3;
  word-break: break-all;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.col-first .base-dept {
  color: #A88A55;
}

/* ============ 榜单列表 ============ */
.rank-list-sheet {
  background-color: #FFFFFF;
  border: 1rpx solid #ECE9E2;
  border-radius: 24rpx;
  margin: 20rpx 32rpx 0;
  padding: 10rpx 24rpx 16rpx;
}

.list-header-row {
  display: flex;
  justify-content: space-between;
  font-size: 21rpx;
  color: #A2A8B0;
  padding: 18rpx 12rpx 14rpx;
  border-bottom: 1rpx solid #F1EEE7;
  letter-spacing: 0.5rpx;
}

.rank-row-item {
  display: flex;
  align-items: center;
  padding: 22rpx 12rpx;
  border-bottom: 1rpx solid #F5F2EB;
  position: relative;
}

.rank-row-item:last-of-type {
  border-bottom: none;
}

.is-me-highlight {
  background-color: #F3F8F5;
  border-radius: 14rpx;
  border-bottom: 1rpx solid transparent;
  margin: 4rpx 0;
}

.is-me-highlight::before {
  content: '';
  position: absolute;
  left: 0;
  top: 20rpx;
  bottom: 20rpx;
  width: 6rpx;
  border-radius: 3rpx;
  background-color: #0E6A4E;
}

.rank-num-badge {
  font-size: 26rpx;
  font-weight: 600;
  color: #9AA1AB;
  width: 52rpx;
  text-align: center;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.rank-user-avatar {
  width: 68rpx;
  height: 68rpx;
  border-radius: 50%;
  background-color: #F1EFE9;
  color: #5C6470;
  font-size: 25rpx;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-left: 10rpx;
  flex-shrink: 0;
}

.avatar-me {
  background-color: #DFEDE7;
  color: #0E6A4E;
}

.rank-user-details {
  flex: 1;
  margin-left: 20rpx;
  min-width: 0;
}

.rank-user-name {
  font-size: 27rpx;
  font-weight: 600;
  color: #1D2129;
  display: flex;
  align-items: center;
  gap: 10rpx;
}

.me-tag {
  font-size: 18rpx;
  color: #0E6A4E;
  background-color: #E4F0EB;
  padding: 2rpx 10rpx;
  border-radius: 8rpx;
  font-weight: 500;
}

.rank-user-dept {
  font-size: 21rpx;
  color: #9AA1AB;
  margin-top: 4rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rank-points-val {
  font-size: 30rpx;
  font-weight: 700;
  color: #1D2129;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.pts-unit-txt {
  font-size: 20rpx;
  color: #9AA1AB;
  font-weight: 400;
  margin-left: 4rpx;
}

.no-more-txt {
  text-align: center;
  padding: 36rpx 0;
  font-size: 21rpx;
  color: #B4B9C0;
}

/* ============ 我的位次吸底栏 ============ */
.my-sticky-rank {
  position: fixed;
  left: 0;
  right: 0;
  bottom: var(--window-bottom, 50px);
  z-index: 99;
  box-sizing: border-box;
  padding: 18rpx 32rpx;
  background-color: #FFFFFF;
  border-top: 1rpx solid #ECE9E2;
  box-shadow: 0 -8rpx 24rpx rgba(29, 33, 41, 0.05);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.sticky-left {
  display: flex;
  align-items: center;
  gap: 16rpx;
  flex: 1;
  min-width: 0;
}

.unlogged-box {
  gap: 14rpx;
}

.unlogged-icon {
  width: 64rpx;
  height: 64rpx;
  border-radius: 50%;
  background-color: #F1EFE9;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.rank-pill {
  font-size: 21rpx;
  font-weight: 600;
  padding: 6rpx 16rpx;
  border-radius: 10rpx;
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: 4rpx;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.pill-gold {
  background-color: #F6EFDF;
  color: #8C5E14;
}

.pill-silver {
  background-color: #F0F1F2;
  color: #5C6470;
}

.pill-bronze {
  background-color: #F4EAE1;
  color: #8C5A35;
}

.pill-brand {
  background-color: #E4F0EB;
  color: #0E6A4E;
}

.sticky-text-col {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.my-name-row {
  display: flex;
  align-items: center;
  gap: 8rpx;
}

.my-name-txt {
  font-size: 26rpx;
  font-weight: 600;
  color: #1D2129;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.me-tag-pill {
  font-size: 17rpx;
  color: #0E6A4E;
  background-color: #E4F0EB;
  padding: 1rpx 8rpx;
  border-radius: 6rpx;
  flex-shrink: 0;
}

.my-sub-txt {
  display: flex;
  align-items: center;
  gap: 6rpx;
  font-size: 20rpx;
  color: #9AA1AB;
  margin-top: 4rpx;
  overflow: hidden;
}

.my-sub-txt text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sticky-right {
  display: flex;
  align-items: center;
  gap: 6rpx;
  margin-left: 16rpx;
  flex-shrink: 0;
}

.pts-box {
  display: flex;
  align-items: baseline;
  gap: 4rpx;
}

.my-pts-num {
  font-size: 32rpx;
  font-weight: 700;
  color: #1D2129;
  letter-spacing: -0.5rpx;
  font-variant-numeric: tabular-nums;
}

.my-pts-unit {
  font-size: 19rpx;
  color: #9AA1AB;
}

.detail-arrow {
  font-size: 21rpx;
  color: #B4B9C0;
  margin-left: 4rpx;
}

.login-action-btn {
  font-size: 23rpx;
  font-weight: 600;
  color: #FFFFFF;
  background-color: #0E6A4E;
  padding: 12rpx 26rpx;
  border-radius: 12rpx;
}
</style>
