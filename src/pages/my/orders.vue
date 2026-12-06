<script setup lang="ts">
import { ref } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { useUserStore } from '@/stores'
import {
  getMyOrdersApi,
  cancelMyOrderApi,
  type StudentGiftOrder
} from '@/api/gift'
import { resolveImageUrl } from '@/utils/image'

const userStore = useUserStore()

const currentTab = ref<number | undefined>(undefined) // undefined = 全部, 1 = 待提货, 2 = 已核销, 3 = 已取消
const loading = ref(false)
const orderList = ref<StudentGiftOrder[]>([])

// 提货码大字出示弹窗
const showCodeModal = ref(false)
const activePickupCode = ref('')

const fetchOrders = async () => {
  loading.value = true
  try {
    const res = await getMyOrdersApi({
      page: 1,
      size: 50,
      status: currentTab.value
    })
    const list = res?.records || (Array.isArray(res) ? res : [])
    orderList.value = list
  } catch (err: any) {
    uni.showToast({ title: err.message || '获取订单失败', icon: 'none' })
  } finally {
    loading.value = false
    uni.stopPullDownRefresh()
  }
}

const handleTabChange = (statusVal: number | undefined) => {
  currentTab.value = statusVal
  fetchOrders()
}

const openCodeModal = (code: string) => {
  activePickupCode.value = code
  showCodeModal.value = true
}

const closeCodeModal = () => {
  showCodeModal.value = false
}

const handleCancelOrder = (order: StudentGiftOrder) => {
  uni.showModal({
    title: '确认取消订单',
    content: `取消后该笔兑换订单将作废，扣减的 ${order.pointsCost} 积分将原路返还至您的账户。\n\n确认退订吗？`,
    confirmText: '确认退订',
    cancelText: '再想想',
    confirmColor: '#ef4444',
    success: async (res) => {
      if (!res.confirm) return
      try {
        await cancelMyOrderApi(order.id)
        // 核心修复：仅返还用户可用积分(currentPoints)，严禁虚增历史总积分(totalPoints)
        userStore.refundPoints(order.pointsCost)
        uni.showToast({
          title: `订单已取消，+${order.pointsCost} 积分已原路退回！`,
          icon: 'none'
        })
        fetchOrders()
      } catch (err: any) {
        uni.showToast({ title: err.message || '取消订单失败', icon: 'none' })
      }
    }
  })
}

onPullDownRefresh(() => {
  fetchOrders()
})

onShow(() => {
  fetchOrders()
})
</script>

<template>
  <view class="my-orders-page">
    <!-- 状态切换 -->
    <view class="tab-strip">
      <view
        :class="['tab-btn', currentTab === undefined ? 'active' : '']"
        @click="handleTabChange(undefined)"
      >
        全部
      </view>
      <view
        :class="['tab-btn', currentTab === 1 ? 'active' : '']"
        @click="handleTabChange(1)"
      >
        待提货
      </view>
      <view
        :class="['tab-btn', currentTab === 2 ? 'active' : '']"
        @click="handleTabChange(2)"
      >
        已核销
      </view>
      <view
        :class="['tab-btn', currentTab === 3 ? 'active' : '']"
        @click="handleTabChange(3)"
      >
        已取消
      </view>
    </view>

    <!-- 订单列表 -->
    <view class="orders-wrap">
      <view
        v-for="order in orderList"
        :key="order.id"
        class="order-card"
      >
        <view class="order-card-top">
          <text class="order-no">{{ order.orderNo }}</text>
          <view
            :class="[
              'status-tag',
              order.status === 1
                ? 'warning'
                : order.status === 2
                ? 'success'
                : 'info'
            ]"
          >
            <view class="status-dot" />
            {{
              order.status === 1
                ? '待提货'
                : order.status === 2
                ? '已核销'
                : '已取消'
            }}
          </view>
        </view>

        <view class="order-card-middle">
          <view class="thumb-box">
            <image
              v-if="order.giftImage"
              :src="resolveImageUrl(order.giftImage)"
              mode="aspectFill"
              class="thumb-img"
            />
            <app-icon v-else name="gift" :size="44" color="#B4B9C0" stroke-width="1.4" />
          </view>
          <view class="order-meta">
            <view class="gift-title">{{ order.giftName || '校园礼品' }}</view>
            <view class="order-sub">
              {{ order.quantity }} 件 · {{ order.createTime }}
            </view>
            <view class="points-cost-txt" :class="{ refunded: order.status === 3 }">
              {{ order.status === 3 ? `+${order.pointsCost}` : `-${order.pointsCost}` }}
              <text class="pts-unit">积分</text>
            </view>
          </view>
        </view>

        <!-- 备注 / 退单原因 -->
        <view v-if="order.status === 2 && order.remark" class="fulfillment-info-box">
          <app-icon name="check-circle" :size="22" color="#0E6A4E" />
          <text class="info-content">{{ order.remark }}</text>
        </view>
        <view v-else-if="order.status === 3 && order.cancelReason" class="fulfillment-info-box cancel">
          <app-icon name="alert-circle" :size="22" color="#B23B33" />
          <text class="info-content">{{ order.cancelReason }}</text>
        </view>

        <view class="order-card-bottom">
          <!-- 提货码 -->
          <view class="code-area" :class="{ invalid: order.status !== 1 }">
            <text class="code-label">{{ order.status === 1 ? '提货码' : '已失效' }}</text>
            <text class="code-badge">{{ order.pickupCode }}</text>
          </view>

          <view class="action-buttons">
            <template v-if="order.status === 1">
              <button class="card-btn outline" @click="handleCancelOrder(order)">
                取消
              </button>
              <button class="card-btn primary" @click="openCodeModal(order.pickupCode)">
                出示提货码
              </button>
            </template>
            <template v-else-if="order.status === 2">
              <text class="archived-txt success">
                已核销{{ order.deliveryTime ? ' · ' + order.deliveryTime : '' }}
              </text>
            </template>
            <template v-else>
              <text class="archived-txt">{{ order.refundPointsStatus === 0 ? '订单已关闭' : '积分已退回' }}</text>
            </template>
          </view>
        </view>
      </view>

      <!-- 空状态 -->
      <app-empty
        v-if="!loading && orderList.length === 0"
        icon="package"
        title="暂无兑换订单"
        desc="去积分商城逛逛，用积分换一份校园纪念品"
      />
    </view>

    <!-- 提货码弹窗 -->
    <view v-if="showCodeModal" class="modal-mask" @click="closeCodeModal">
      <view class="modal-content" @click.stop>
        <view class="modal-icon-box">
          <app-icon name="ticket" :size="48" color="#0E6A4E" stroke-width="1.5" />
        </view>
        <view class="modal-title">提货核销凭证</view>
        <view class="modal-sub">请向现场管理员出示下方提货码</view>

        <view class="big-pickup-code">{{ activePickupCode }}</view>

        <view class="modal-loc-info">
          <view class="loc-row"><text class="loc-k">提货地点</text><text class="loc-v">大学生活动中心 102 创客中心</text></view>
          <view class="loc-row"><text class="loc-k">开放时间</text><text class="loc-v">周一至周五 09:00 – 17:30</text></view>
          <view class="loc-row"><text class="loc-k">提货时效</text><text class="loc-v">保留 24 小时，逾期自动关单退分</text></view>
        </view>

        <button class="modal-close-btn" @click="closeCodeModal">
          完成
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.my-orders-page {
  min-height: 100vh;
  background-color: #F5F3EE;
  padding-bottom: 40rpx;
}

/* ============ 状态切换 ============ */
.tab-strip {
  display: flex;
  padding: 0 16rpx;
  position: sticky;
  top: var(--window-top, 0);
  z-index: 20;
  background-color: #F5F3EE;
}

.tab-btn {
  flex: 1;
  text-align: center;
  height: 88rpx;
  line-height: 88rpx;
  font-size: 26rpx;
  color: #7A818B;
  position: relative;
}

.tab-btn.active {
  color: #1D2129;
  font-weight: 700;
}

.tab-btn.active::after {
  content: '';
  position: absolute;
  bottom: 8rpx;
  left: 50%;
  transform: translateX(-50%);
  width: 32rpx;
  height: 6rpx;
  border-radius: 3rpx;
  background-color: #0E6A4E;
}

/* ============ 订单卡片 ============ */
.orders-wrap {
  padding: 12rpx 32rpx;
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.order-card {
  background-color: #FFFFFF;
  border-radius: 22rpx;
  border: 1rpx solid #ECE9E2;
  padding: 24rpx 28rpx;
}

.order-card-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 18rpx;
  border-bottom: 1rpx solid #F5F2EB;
}

.order-no {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 20rpx;
  color: #A2A8B0;
  letter-spacing: 0.5rpx;
}

.status-tag {
  display: flex;
  align-items: center;
  gap: 8rpx;
  font-size: 21rpx;
  color: #7A818B;
}

.status-dot {
  width: 10rpx;
  height: 10rpx;
  border-radius: 50%;
  background-color: #B4B9C0;
}

.status-tag.warning { color: #A06A17; }
.status-tag.warning .status-dot { background-color: #A06A17; }

.status-tag.success { color: #0E6A4E; }
.status-tag.success .status-dot { background-color: #0E6A4E; }

.status-tag.info { color: #9AA1AB; }
.status-tag.info .status-dot { background-color: #C3C8CF; }

.order-card-middle {
  display: flex;
  gap: 20rpx;
  margin: 22rpx 0;
}

.thumb-box {
  width: 112rpx;
  height: 112rpx;
  background-color: #F7F5F0;
  border-radius: 16rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  overflow: hidden;
}

.thumb-img {
  width: 100%;
  height: 100%;
}

.order-meta {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-width: 0;
}

.gift-title {
  font-weight: 600;
  color: #1D2129;
  font-size: 27rpx;
  line-height: 1.45;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.order-sub {
  font-size: 21rpx;
  color: #A2A8B0;
  margin-top: 6rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.points-cost-txt {
  font-size: 28rpx;
  font-weight: 700;
  color: #A06A17;
  margin-top: 8rpx;
  font-variant-numeric: tabular-nums;
}

.points-cost-txt.refunded {
  color: #0E6A4E;
}

.pts-unit {
  font-size: 20rpx;
  color: #9AA1AB;
  font-weight: 400;
  margin-left: 4rpx;
}

.fulfillment-info-box {
  background-color: #F3F8F5;
  border-radius: 12rpx;
  padding: 14rpx 18rpx;
  margin-bottom: 16rpx;
  display: flex;
  align-items: flex-start;
  gap: 10rpx;
  font-size: 21rpx;
}

.fulfillment-info-box.cancel {
  background-color: #FAF6F5;
}

.info-content {
  color: #6B7280;
  flex: 1;
  word-break: break-all;
  line-height: 1.5;
}

.order-card-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-top: 20rpx;
  border-top: 1rpx solid #F5F2EB;
}

.code-area {
  display: flex;
  align-items: center;
  gap: 10rpx;
  min-width: 0;
}

.code-label {
  font-size: 21rpx;
  color: #9AA1AB;
  flex-shrink: 0;
}

.code-badge {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-weight: 700;
  color: #0E6A4E;
  background-color: #F3F8F5;
  border: 1rpx dashed #A9C8BC;
  padding: 4rpx 14rpx;
  border-radius: 8rpx;
  font-size: 23rpx;
  letter-spacing: 1rpx;
  white-space: nowrap;
}

.code-area.invalid .code-badge {
  color: #B4B9C0;
  background-color: #F5F3EE;
  border-color: #E6E2DA;
  text-decoration: line-through;
}

.action-buttons {
  display: flex;
  gap: 12rpx;
  align-items: center;
  flex-shrink: 0;
  margin-left: 12rpx;
}

.card-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 58rpx;
  line-height: 1;
  padding: 0 24rpx;
  font-size: 22rpx;
  border-radius: 999rpx;
  margin: 0;
  border: none;
  white-space: nowrap;
}

.card-btn::after {
  border: none;
}

.card-btn.outline {
  background-color: #FFFFFF;
  border: 1rpx solid #E6E2DA;
  color: #6B7280;
}

.card-btn.primary {
  background-color: #0E6A4E;
  color: #FFFFFF;
  font-weight: 500;
}

.archived-txt {
  font-size: 21rpx;
  color: #A2A8B0;
}

.archived-txt.success {
  color: #0E6A4E;
}

/* ============ 提货码弹窗 ============ */
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(17, 20, 24, 0.55);
  z-index: 500;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48rpx;
}

.modal-content {
  background: #FFFFFF;
  border-radius: 28rpx;
  padding: 44rpx 40rpx 36rpx;
  width: 100%;
  max-width: 580rpx;
  text-align: center;
}

.modal-icon-box {
  width: 96rpx;
  height: 96rpx;
  border-radius: 50%;
  background-color: #E4F0EB;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 18rpx;
}

.modal-title {
  font-size: 32rpx;
  font-weight: 700;
  color: #1D2129;
}

.modal-sub {
  font-size: 22rpx;
  color: #8A9099;
  margin-top: 8rpx;
}

.big-pickup-code {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 52rpx;
  font-weight: 700;
  letter-spacing: 8rpx;
  color: #0E6A4E;
  background-color: #F3F8F5;
  border: 2rpx dashed #A9C8BC;
  border-radius: 14rpx;
  padding: 22rpx;
  margin: 28rpx 0 24rpx;
}

.modal-loc-info {
  background-color: #FAF9F6;
  border-radius: 14rpx;
  padding: 20rpx 24rpx;
  margin-bottom: 30rpx;
  display: flex;
  flex-direction: column;
  gap: 10rpx;
}

.loc-row {
  display: flex;
  font-size: 21rpx;
  line-height: 1.5;
}

.loc-k {
  width: 132rpx;
  text-align: left;
  color: #A2A8B0;
  flex-shrink: 0;
}

.loc-v {
  flex: 1;
  text-align: left;
  color: #4A5058;
}

.modal-close-btn {
  width: 100%;
  height: 84rpx;
  line-height: 84rpx;
  border-radius: 16rpx;
  background-color: #0E6A4E;
  color: #FFFFFF;
  font-size: 27rpx;
  font-weight: 600;
  border: none;
  margin: 0;
}

.modal-close-btn::after {
  border: none;
}
</style>
