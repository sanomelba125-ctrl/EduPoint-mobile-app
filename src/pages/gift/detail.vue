<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { useUserStore } from '@/stores'
import { storeToRefs } from 'pinia'
import {
  getGiftDetailApi,
  getGiftExchangeTokenApi,
  seckillExchangeApi,
  getSeckillResultApi,
  generateExchangeRequestId,
  type GiftItem,
  type GiftExchangeResult,
  type SeckillResult
} from '@/api/gift'
import { resolveImageUrl } from '@/utils/image'

const userStore = useUserStore()
const { userInfo } = storeToRefs(userStore)

const giftId = ref<number>(0)
const loading = ref(false)
const gift = ref<GiftItem | null>(null)
const quantity = ref(1)
const submitting = ref(false)
const confirming = ref(false)

/**
 * 服务端下发的防重兑换令牌 (P2-2 治理升级)：
 * 进入页面时从服务端预申请（存 Redis，TTL 10min），提交时强制回传核验即焚，防重进页面重复下单
 */
const exchangeToken = ref<string>('')

/**
 * 本次兑换意图的幂等标识：
 * 进入页面时生成一次，提交失败（含弱网中断后重试）复用同一个标识，避免服务端重复落单；
 * 兑换成功后重置，下一次兑换视为新的意图。
 */
const requestId = ref<string>(generateExchangeRequestId())

// 提货核验信息（默认带入学籍档案资料，若缺失留空由用户输入）
const getValidName = (name?: string) => (name && name !== '未登录' ? name : '')
const receiverName = ref(getValidName(userInfo.value?.name))
const receiverPhone = ref(userInfo.value?.phone || '')
const receiverAddress = ref('大学生活动中心一楼 102 创客服务台')

watch(
  () => userInfo.value,
  (val) => {
    if (val && val.name && val.name !== '未登录') receiverName.value = val.name
    if (val && val.phone) receiverPhone.value = val.phone
  },
  { immediate: true }
)

// 兑换成功弹窗状态
const showSuccessModal = ref(false)
const exchangeResult = ref<GiftExchangeResult | null>(null)

const currentPoints = computed(() => userInfo.value.currentPoints || 0)

const totalCost = computed(() => {
  if (!gift.value) return 0
  return (gift.value.pointsCost || 0) * quantity.value
})

const afterBalance = computed(() => {
  return currentPoints.value - totalCost.value
})

const canExchange = computed(() => {
  if (!gift.value) return false
  if (gift.value.stock < quantity.value) return false
  if (currentPoints.value < totalCost.value) return false
  return true
})

const fetchToken = async () => {
  if (!giftId.value) return
  try {
    const tokenRes = await getGiftExchangeTokenApi(giftId.value)
    if (tokenRes && tokenRes.token) {
      exchangeToken.value = tokenRes.token
    }
  } catch (e) {
    console.warn('获取防重兑换令牌失败(将降级处理)', e)
  }
}

const fetchDetail = async () => {
  if (!giftId.value) return
  loading.value = true
  try {
    const res = await getGiftDetailApi(giftId.value)
    gift.value = res
    // P2-2 治理：进入页面时从服务端预申请防重 Token (Token 桶机制)
    fetchToken()
  } catch (err: any) {
    uni.showToast({ title: err.message || '获取礼品详情失败', icon: 'none' })
  } finally {
    loading.value = false
  }
}

const adjustQty = (delta: number) => {
  if (!gift.value) return
  const next = quantity.value + delta
  if (next < 1) return
  const maxAllowed = Math.min(gift.value.stock, 5)
  if (next > maxAllowed) {
    uni.showToast({ title: `每次最多兑换 ${maxAllowed} 件`, icon: 'none' })
    return
  }
  quantity.value = next
}

/**
 * 秒杀结果轮询参数：单次间隔 1 秒、最多 15 次。
 * 服务端落库实测在毫秒级完成，15 秒窗口足以覆盖正常排队；
 * 超出窗口不代表失败，订单可能仍在处理，提示用户去「我的订单」查看。
 */
const SECKILL_POLL_INTERVAL_MS = 1000
const SECKILL_POLL_MAX_ATTEMPTS = 15

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 轮询秒杀订单落库结果。
 * - SUCCESS：返回订单结果（含真实提货码）
 * - FAILED：抛出带 seckillFailed 标记的错误，调用方提示原因并重置兑换意图
 * - 网络抖动：继续重试，不把瞬时失败当成终局
 * - 超出轮询窗口：抛出带 seckillTimeout 标记的错误，保留 requestId 以便重试时幂等命中
 */
const pollSeckillResult = async (reqId: string): Promise<SeckillResult> => {
  for (let attempt = 0; attempt < SECKILL_POLL_MAX_ATTEMPTS; attempt++) {
    await sleep(SECKILL_POLL_INTERVAL_MS)
    let res: SeckillResult
    try {
      res = await getSeckillResultApi(reqId)
    } catch (e) {
      // 单次查询失败（网络抖动/服务重启）不代表订单失败，继续下一轮
      continue
    }
    if (res && res.status === 'SUCCESS') {
      return res
    }
    if (res && res.status === 'FAILED') {
      const failure: any = new Error(res.failReason || '兑换未成功，请稍后重试')
      failure.seckillFailed = true
      throw failure
    }
  }
  const timeout: any = new Error('TIMEOUT')
  timeout.seckillTimeout = true
  throw timeout
}

const handleExchange = async () => {
  if (!gift.value || submitting.value || confirming.value) return
  if (!canExchange.value) {
    if (gift.value.stock < quantity.value) {
      uni.showToast({ title: '库存不足', icon: 'none' })
    } else {
      uni.showToast({ title: '积分不足，无法兑换', icon: 'none' })
    }
    return
  }

  const finalName = receiverName.value.trim() || userInfo.value.name || ''
  const finalPhone = receiverPhone.value.trim() || userInfo.value.phone || ''
  const finalAddress = receiverAddress.value.trim() || '大学生活动中心一楼 102 创客服务台'

  if (!finalName) {
    uni.showToast({ title: '请输入提货联系人姓名', icon: 'none' })
    return
  }
  if (!finalPhone) {
    uni.showToast({ title: '请输入提货联系电话', icon: 'none' })
    return
  }

  confirming.value = true
  uni.showModal({
    title: '确认兑换礼品',
    content: `将消耗 ${totalCost.value} 积分兑换 ${quantity.value} 件「${gift.value.name}」，核销提货人：${finalName}（${finalPhone}），是否确认？`,
    confirmText: '立即兑换',
    cancelText: '再想想',
    complete: () => {
      confirming.value = false
    },
    success: async (res) => {
      if (!res.confirm) return
      submitting.value = true
      // 轮询必须复用与下单完全相同的兑换意图标识；只有确认成功后才重置
      const currentRequestId = requestId.value
      const currentQuantity = quantity.value
      try {
        // 秒杀通道：同步段只做 Redis 原子预扣与事务性发件箱落库，
        // 订单由 MQ 异步落库，因此这里拿到的是受理结果（pickupCode=QUEUED）而不是提货码
        await seckillExchangeApi({
          requestId: currentRequestId,
          exchangeToken: exchangeToken.value,
          giftId: gift.value!.id,
          quantity: currentQuantity,
          receiverName: finalName,
          receiverPhone: finalPhone,
          receiverAddress: finalAddress
        })

        // 轮询到终局：SUCCESS 拿真实提货码，FAILED 拿明确失败原因，超时提示去订单页查看
        const finalResult = await pollSeckillResult(currentRequestId)

        // 本次兑换意图已完成，重置幂等标识，下一次兑换获取新标识与 Token
        requestId.value = generateExchangeRequestId()
        fetchToken()

        // 核心亮点：全局更新 Pinia 中的用户可用积分
        // 余额以服务端落库后的权威值为准，避免本地推算与服务端实际扣减漂移
        const remainPoints = typeof finalResult.remainPoints === 'number'
          ? finalResult.remainPoints
          : currentPoints.value - totalCost.value
        userStore.updatePoints(remainPoints - currentPoints.value)
        if (gift.value) {
          gift.value.stock = Math.max(0, gift.value.stock - currentQuantity)
        }

        exchangeResult.value = {
          orderNo: finalResult.orderNo || '',
          pickupCode: finalResult.pickupCode || '',
          pointsCost: typeof finalResult.pointsCost === 'number' ? finalResult.pointsCost : totalCost.value,
          remainPoints,
          giftName: finalResult.giftName || gift.value?.name || '',
          quantity: typeof finalResult.quantity === 'number' ? finalResult.quantity : currentQuantity
        }
        showSuccessModal.value = true
      } catch (err: any) {
        if (err && err.seckillTimeout) {
          // 订单可能仍在处理：保留 requestId，用户重试会命中同一兑换意图而不会重复下单
          uni.showToast({ title: '订单仍在处理中，请稍后在「我的订单」查看', icon: 'none', duration: 3000 })
        } else if (err && err.seckillFailed) {
          // 服务端已确定不会落库：换一个新的兑换意图，允许用户重新兑换
          uni.showToast({ title: err.message || '兑换未成功，请稍后重试', icon: 'none', duration: 3000 })
          requestId.value = generateExchangeRequestId()
          fetchToken()
        } else {
          const msg = err?.message && (err.message.includes('重新进入') || err.message.includes('令牌已失效'))
            ? '防重令牌已刷新，请再次点击兑换！'
            : (err?.message || '兑换失败，请稍后重试')
          uni.showToast({ title: msg, icon: 'none' })
          // 令牌可能已失效或被消耗，重试前自动刷新
          fetchToken()
        }
      } finally {
        submitting.value = false
      }
    }
  })
}

const goToOrders = () => {
  showSuccessModal.value = false
  uni.navigateTo({
    url: '/pages/my/orders'
  })
}

const goToMall = () => {
  showSuccessModal.value = false
  uni.navigateBack()
}

onLoad((query: any) => {
  if (query && query.id) {
    giftId.value = Number(query.id)
    fetchDetail()
  }
})
</script>

<template>
  <view class="gift-detail-page">
    <!-- 顶部大图展示 -->
    <view class="hero-image-box">
      <image
        v-if="gift?.image"
        :src="resolveImageUrl(gift.image)"
        mode="aspectFit"
        class="hero-img"
      />
      <view v-else class="hero-placeholder">
        <app-icon name="gift" :size="64" color="#cbd5e1" stroke-width="1.6" />
      </view>
    </view>

    <!-- 详情卡片内容 -->
    <view v-if="gift" class="content-wrap">
      <!-- 基础分值与标题 -->
      <view class="detail-card">
        <view class="points-row">
          <text class="unit-points">{{ gift.pointsCost }}</text>
          <text class="unit-text">积分 / 件</text>
        </view>
        <view class="detail-title">{{ gift.name }}</view>
        <view class="meta-row">
          <text class="stock-info">
            库存剩余：<text class="stock-val">{{ gift.stock }}</text> 件
          </text>
          <view class="tag-pill">线下自提 · 库存实时校验</view>
        </view>
        <view v-if="gift.description" class="gift-desc">
          {{ gift.description }}
        </view>
      </view>

      <!-- 数量步进控制 -->
      <view class="detail-card">
        <view class="stepper-row">
          <view>
            <view class="stepper-title">兑换数量</view>
            <view class="stepper-sub">每单限兑 5 件 · 扣减可用积分</view>
          </view>
          <view class="stepper-box">
            <button class="step-btn" :disabled="quantity <= 1" @click="adjustQty(-1)">-</button>
            <text class="step-val">{{ quantity }}</text>
            <button class="step-btn" :disabled="quantity >= Math.min(gift.stock, 5)" @click="adjustQty(1)">+</button>
          </view>
        </view>

        <view class="balance-calc-bar">
          <text>当前可用余额: <text class="font-bold">{{ currentPoints }}</text> 积分</text>
          <text>
            扣除后剩余:
            <text :class="['font-bold', afterBalance >= 0 ? 'text-success' : 'text-danger']">
              {{ afterBalance }}
            </text> 积分
          </text>
        </view>
      </view>

      <!-- 提货核验信息 -->
      <view class="detail-card">
        <view class="section-header-row">
          <text class="notice-title">提货核验信息</text>
          <text v-if="receiverName && receiverPhone" class="tag-auto">已匹配学籍档案</text>
        </view>
        <view class="delivery-form">
          <view class="form-row">
            <text class="form-label">提货姓名</text>
            <input class="form-input" v-model="receiverName" placeholder="提货人姓名" />
          </view>
          <view class="form-row">
            <text class="form-label">联系电话</text>
            <input class="form-input" v-model="receiverPhone" type="number" placeholder="现场核销联系电话" />
          </view>
          <view class="form-row">
            <text class="form-label">自提地点</text>
            <input class="form-input" v-model="receiverAddress" placeholder="自提服务点" />
          </view>
        </view>
      </view>

      <!-- 提货与履约须知 -->
      <view class="detail-card">
        <view class="notice-title">提货与履约须知</view>
        <view class="notice-list">
          <view class="notice-item">• <text class="item-bold">自提地点：</text>大学生活动中心一楼 102 创客服务台</view>
          <view class="notice-item">• <text class="item-bold">开放时间：</text>周一至周五 09:00 - 17:30</view>
          <view class="notice-item">• <text class="item-bold">核销流程：</text>兑换成功将生成专属提货码，出示给现场管理员核验核销。</view>
          <view class="notice-item">• <text class="item-bold">提货时效：</text>提货有效期为 <text class="text-danger item-bold">24 小时（1天）</text>，逾期未提货系统将自动关单并全额原路退还积分。</view>
          <view class="notice-item">• <text class="item-bold">退单政策：</text>核销前可在「我的订单」随时自主取消，积分即时原路退回。</view>
        </view>
      </view>
    </view>

    <!-- 底部固定兑换条 -->
    <view v-if="gift" class="fixed-bottom-bar">
      <view class="cost-summary">
        <view class="cost-label">合计所需积分</view>
        <view class="cost-number">
          {{ totalCost }} <text class="cost-unit">积分</text>
        </view>
      </view>
      <button
        class="exchange-submit-btn"
        :disabled="!canExchange || submitting"
        @click="handleExchange"
      >
        {{
          gift.stock <= 0
            ? '已兑罄'
            : currentPoints < totalCost
            ? '可用积分不足'
            : submitting
            ? '排队落库中...'
            : '立即确认兑换'
        }}
      </button>
    </view>

    <!-- 兑换成功凭证弹窗 -->
    <view v-if="showSuccessModal" class="modal-mask">
      <view class="modal-card">
        <view class="success-icon-box">
          <text class="success-icon">✓</text>
        </view>
        <view class="success-title">兑换成功</view>
        <view class="success-sub">请凭下方提货码至大活 102 室现场核销领取</view>

        <view class="pickup-code-display">
          {{ exchangeResult?.pickupCode || '待生成提货凭证' }}
        </view>

        <view class="modal-btns">
          <button class="modal-btn outline" @click="goToMall">继续逛逛</button>
          <button class="modal-btn primary" @click="goToOrders">查看订单</button>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.gift-detail-page {
  min-height: 100vh;
  background-color: #f5f6f8;
  padding-bottom: 140rpx;
}

.hero-image-box {
  height: 420rpx;
  background: #f8fafc;
  display: flex;
  align-items: center;
  justify-content: center;
  border-bottom: 1rpx solid #e2e8f0;
}

.hero-img {
  width: 100%;
  height: 100%;
}

.hero-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
}

.placeholder-icon {
  font-size: 140rpx;
  opacity: 0.85;
}

.content-wrap {
  padding: 24rpx 32rpx;
  display: flex;
  flex-direction: column;
  gap: 24rpx;
}

.detail-card {
  background: #ffffff;
  border-radius: 16rpx;
  border: 1rpx solid #e2e8f0;
  padding: 28rpx 32rpx;
  box-shadow: 0 2rpx 6rpx rgba(0, 0, 0, 0.02);
}

.points-row {
  display: flex;
  align-items: baseline;
  gap: 8rpx;
  color: #f59e0b;
}

.unit-points {
  font-size: 48rpx;
  font-weight: 700;
  line-height: 1.1;
}

.unit-text {
  font-size: 24rpx;
  color: #64748b;
}

.detail-title {
  font-size: 32rpx;
  font-weight: 600;
  color: #1e293b;
  margin: 16rpx 0 12rpx;
  line-height: 1.4;
}

.meta-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 24rpx;
  color: #64748b;
}

.stock-info {
  color: #475569;
}

.stock-val {
  font-weight: 600;
  color: #1e293b;
}

.tag-pill {
  font-size: 22rpx;
  color: #2563eb;
  background: #eff6ff;
  border-radius: 20rpx;
  padding: 4rpx 16rpx;
}

.gift-desc {
  margin-top: 16rpx;
  padding-top: 16rpx;
  border-top: 1rpx solid #f2f6fc;
  font-size: 24rpx;
  color: #475569;
  line-height: 1.5;
}

.stepper-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.stepper-title {
  font-size: 28rpx;
  font-weight: 600;
  color: #1e293b;
}

.stepper-sub {
  font-size: 22rpx;
  color: #64748b;
  margin-top: 4rpx;
}

.stepper-box {
  display: inline-flex;
  align-items: center;
  border: 1rpx solid #e2e8f0;
  border-radius: 8rpx;
  overflow: hidden;
  background: #ffffff;
}

.step-btn {
  width: 64rpx;
  height: 64rpx;
  line-height: 60rpx;
  background: #f8fafc;
  border: none;
  font-size: 32rpx;
  font-weight: bold;
  color: #475569;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  margin: 0;
}

.step-btn[disabled] {
  color: #cbd5e1;
}

.step-val {
  width: 80rpx;
  text-align: center;
  font-size: 28rpx;
  font-weight: 600;
  color: #1e293b;
}

.balance-calc-bar {
  background: #f8fafc;
  border-radius: 8rpx;
  padding: 16rpx 24rpx;
  margin-top: 24rpx;
  font-size: 24rpx;
  color: #475569;
  display: flex;
  justify-content: space-between;
}

.font-bold {
  font-weight: 600;
}

.text-success {
  color: #10b981;
}

.text-danger {
  color: #ef4444;
}

.notice-title {
  font-size: 28rpx;
  font-weight: 600;
  color: #1e293b;
}

.section-header-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20rpx;
}

.tag-auto {
  font-size: 20rpx;
  color: #10b981;
  background-color: #ecfdf5;
  padding: 4rpx 14rpx;
  border-radius: 20rpx;
}

.delivery-form {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.form-row {
  display: flex;
  align-items: center;
  background: #f8fafc;
  padding: 16rpx 20rpx;
  border-radius: 12rpx;
  border: 1rpx solid #e2e8f0;
}

.form-label {
  width: 160rpx;
  font-size: 24rpx;
  color: #475569;
  font-weight: 500;
}

.form-input {
  flex: 1;
  font-size: 26rpx;
  color: #1e293b;
}

.notice-list {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  font-size: 24rpx;
  color: #475569;
  line-height: 1.6;
}

.item-bold {
  font-weight: 600;
  color: #1e293b;
}

.fixed-bottom-bar {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  background: #ffffff;
  padding: 16rpx 32rpx;
  box-shadow: 0 -4rpx 20rpx rgba(0, 0, 0, 0.05);
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1rpx solid #e2e8f0;
  z-index: 100;
}

.cost-summary {
  display: flex;
  flex-direction: column;
}

.cost-label {
  font-size: 22rpx;
  color: #64748b;
}

.cost-number {
  font-size: 36rpx;
  font-weight: 700;
  color: #f59e0b;
}

.cost-unit {
  font-size: 24rpx;
  font-weight: normal;
  color: #64748b;
}

.exchange-submit-btn {
  background-color: #2563eb;
  color: #ffffff;
  font-size: 28rpx;
  font-weight: 600;
  border-radius: 40rpx;
  padding: 0 44rpx;
  height: 80rpx;
  line-height: 80rpx;
  border: none;
}

.exchange-submit-btn[disabled] {
  background-color: #cbd5e1;
  color: #ffffff;
}

.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.65);
  z-index: 500;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48rpx;
}

.modal-card {
  background: #ffffff;
  border-radius: 16rpx;
  padding: 48rpx 40rpx 40rpx;
  width: 100%;
  max-width: 600rpx;
  text-align: center;
  box-shadow: 0 20rpx 60rpx rgba(0, 0, 0, 0.15);
}

.success-icon-box {
  width: 88rpx;
  height: 88rpx;
  border-radius: 50%;
  background: #ecfdf5;
  color: #10b981;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 16rpx;
}

.success-icon {
  font-size: 48rpx;
  font-weight: bold;
}

.success-title {
  font-size: 34rpx;
  font-weight: 700;
  color: #1e293b;
  margin-bottom: 8rpx;
}

.success-sub {
  font-size: 24rpx;
  color: #64748b;
  line-height: 1.4;
}

.pickup-code-display {
  font-family: monospace;
  font-size: 48rpx;
  letter-spacing: 6rpx;
  font-weight: 700;
  color: #2563eb;
  background: #eff6ff;
  border: 2rpx dashed #b3d8ff;
  border-radius: 8rpx;
  padding: 20rpx;
  margin: 28rpx 0 36rpx;
}

.modal-btns {
  display: flex;
  gap: 16rpx;
}

.modal-btn {
  flex: 1;
  height: 72rpx;
  line-height: 72rpx;
  font-size: 26rpx;
  border-radius: 36rpx;
}

.modal-btn.outline {
  background: #f8fafc;
  color: #475569;
  border: 1rpx solid #e2e8f0;
}

.modal-btn.primary {
  background: #2563eb;
  color: #ffffff;
  border: none;
}
</style>
