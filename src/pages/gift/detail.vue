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
    <!-- 顶部大图 -->
    <view class="hero-image-box">
      <image
        v-if="gift?.image"
        :src="resolveImageUrl(gift.image)"
        mode="aspectFill"
        class="hero-img"
      />
      <view v-else class="hero-placeholder">
        <app-icon name="gift" :size="72" color="#B4B9C0" stroke-width="1.3" />
      </view>
    </view>

    <!-- 详情内容 -->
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
            库存 <text class="stock-val">{{ gift.stock }}</text> 件
          </text>
          <text class="meta-tag">线下自提 · 实时校验</text>
        </view>
        <view v-if="gift.description" class="gift-desc">
          {{ gift.description }}
        </view>
      </view>

      <!-- 数量步进 -->
      <view class="detail-card">
        <view class="stepper-row">
          <view>
            <view class="stepper-title">兑换数量</view>
            <view class="stepper-sub">每单限兑 5 件</view>
          </view>
          <view class="stepper-box">
            <view class="step-btn" :class="{ disabled: quantity <= 1 }" @click="adjustQty(-1)">−</view>
            <text class="step-val">{{ quantity }}</text>
            <view class="step-btn" :class="{ disabled: quantity >= Math.min(gift.stock, 5) }" @click="adjustQty(1)">+</view>
          </view>
        </view>

        <view class="balance-calc-bar">
          <view class="calc-cell">
            <text class="calc-label">当前可用</text>
            <text class="calc-value">{{ currentPoints }}</text>
          </view>
          <view class="calc-divider" />
          <view class="calc-cell">
            <text class="calc-label">扣除后剩余</text>
            <text :class="['calc-value', afterBalance >= 0 ? 'text-success' : 'text-danger']">
              {{ afterBalance }}
            </text>
          </view>
        </view>
      </view>

      <!-- 提货核验信息 -->
      <view class="detail-card">
        <view class="section-header-row">
          <text class="card-title">提货核验信息</text>
          <text v-if="receiverName && receiverPhone" class="tag-auto">已匹配学籍档案</text>
        </view>
        <view class="delivery-form">
          <view class="form-row">
            <text class="form-label">提货姓名</text>
            <input class="form-input" v-model="receiverName" placeholder="提货人姓名" placeholder-class="input-placeholder" />
          </view>
          <view class="form-row">
            <text class="form-label">联系电话</text>
            <input class="form-input" v-model="receiverPhone" type="number" placeholder="现场核销联系电话" placeholder-class="input-placeholder" />
          </view>
          <view class="form-row">
            <text class="form-label">自提地点</text>
            <input class="form-input" v-model="receiverAddress" placeholder="自提服务点" placeholder-class="input-placeholder" />
          </view>
        </view>
      </view>

      <!-- 提货须知 -->
      <view class="detail-card">
        <text class="card-title">提货与履约须知</text>
        <view class="notice-list">
          <view class="notice-item"><text class="item-bold">自提地点</text>大学生活动中心一楼 102 创客服务台</view>
          <view class="notice-item"><text class="item-bold">开放时间</text>周一至周五 09:00 – 17:30</view>
          <view class="notice-item"><text class="item-bold">核销方式</text>兑换成功后生成专属提货码，出示给现场管理员核验。</view>
          <view class="notice-item"><text class="item-bold">提货时效</text>获取后 <text class="text-danger item-bold">24 小时内</text> 提货，逾期自动关单并全额退还积分。</view>
          <view class="notice-item"><text class="item-bold">退单政策</text>核销前可在「兑换订单」自主取消，积分即时退回。</view>
        </view>
      </view>
    </view>

    <!-- 底部兑换条 -->
    <view v-if="gift" class="fixed-bottom-bar">
      <view class="cost-summary">
        <view class="cost-label">合计</view>
        <view class="cost-number">
          {{ totalCost }}<text class="cost-unit">积分</text>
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
            ? '积分不足'
            : submitting
            ? '排队处理中...'
            : '确认兑换'
        }}
      </button>
    </view>

    <!-- 兑换成功弹窗 -->
    <view v-if="showSuccessModal" class="modal-mask">
      <view class="modal-card">
        <view class="success-icon-box">
          <app-icon name="check-circle" :size="56" color="#0E6A4E" stroke-width="1.6" />
        </view>
        <view class="success-title">兑换成功</view>
        <view class="success-sub">请凭下方提货码至大活 102 室核销领取</view>

        <view class="pickup-code-display">
          {{ exchangeResult?.pickupCode || '待生成' }}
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
  background-color: #F5F3EE;
  padding: 24rpx 0 calc(160rpx + env(safe-area-inset-bottom, 0px));
}

/* ============ 顶部大图 ============ */
.hero-image-box {
  height: 440rpx;
  margin: 0 32rpx;
  background-color: #F7F5F0;
  border: 1rpx solid #ECE9E2;
  border-radius: 24rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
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

/* ============ 内容卡片 ============ */
.content-wrap {
  padding: 20rpx 32rpx 0;
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.detail-card {
  background-color: #FFFFFF;
  border-radius: 22rpx;
  border: 1rpx solid #ECE9E2;
  padding: 30rpx 30rpx 28rpx;
}

.points-row {
  display: flex;
  align-items: baseline;
  gap: 8rpx;
}

.unit-points {
  font-size: 52rpx;
  font-weight: 700;
  color: #A06A17;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  letter-spacing: -1rpx;
}

.unit-text {
  font-size: 22rpx;
  color: #9AA1AB;
}

.detail-title {
  font-size: 33rpx;
  font-weight: 600;
  color: #1D2129;
  margin: 18rpx 0 14rpx;
  line-height: 1.45;
}

.meta-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 23rpx;
  color: #8A9099;
}

.stock-info {
  color: #7A818B;
}

.stock-val {
  font-weight: 600;
  color: #1D2129;
  font-variant-numeric: tabular-nums;
}

.meta-tag {
  font-size: 21rpx;
  color: #0E6A4E;
  background-color: #E4F0EB;
  border-radius: 8rpx;
  padding: 3rpx 12rpx;
}

.gift-desc {
  margin-top: 20rpx;
  padding-top: 20rpx;
  border-top: 1rpx solid #F1EEE7;
  font-size: 24rpx;
  color: #6B7280;
  line-height: 1.65;
}

/* ============ 数量步进 ============ */
.stepper-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.stepper-title {
  font-size: 28rpx;
  font-weight: 600;
  color: #1D2129;
}

.stepper-sub {
  font-size: 21rpx;
  color: #9AA1AB;
  margin-top: 4rpx;
}

.stepper-box {
  display: inline-flex;
  align-items: center;
  gap: 4rpx;
}

.step-btn {
  width: 64rpx;
  height: 64rpx;
  background-color: #F5F3EE;
  border-radius: 14rpx;
  font-size: 34rpx;
  font-weight: 500;
  color: #1D2129;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}

.step-btn:active {
  background-color: #EAE7DF;
}

.step-btn.disabled {
  color: #C3C8CF;
}

.step-val {
  width: 78rpx;
  text-align: center;
  font-size: 30rpx;
  font-weight: 600;
  color: #1D2129;
  font-variant-numeric: tabular-nums;
}

.balance-calc-bar {
  background-color: #FAF9F6;
  border-radius: 16rpx;
  padding: 20rpx 24rpx;
  margin-top: 26rpx;
  display: flex;
  align-items: center;
}

.calc-cell {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.calc-label {
  font-size: 20rpx;
  color: #9AA1AB;
}

.calc-value {
  font-size: 28rpx;
  font-weight: 600;
  color: #1D2129;
  font-variant-numeric: tabular-nums;
}

.calc-divider {
  width: 1rpx;
  height: 48rpx;
  background-color: #E9E5DC;
  margin: 0 24rpx;
}

.text-success {
  color: #0E6A4E;
}

.text-danger {
  color: #B23B33;
}

/* ============ 提货信息 ============ */
.section-header-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20rpx;
}

.card-title {
  font-size: 28rpx;
  font-weight: 600;
  color: #1D2129;
}

.tag-auto {
  font-size: 19rpx;
  color: #0E6A4E;
  background-color: #E4F0EB;
  padding: 3rpx 12rpx;
  border-radius: 8rpx;
}

.delivery-form {
  display: flex;
  flex-direction: column;
  gap: 14rpx;
}

.form-row {
  display: flex;
  align-items: center;
  background-color: #FAF9F6;
  padding: 0 22rpx;
  border-radius: 14rpx;
  height: 84rpx;
}

.form-label {
  width: 140rpx;
  font-size: 24rpx;
  color: #7A818B;
  flex-shrink: 0;
}

.form-input {
  flex: 1;
  font-size: 26rpx;
  color: #1D2129;
  height: 100%;
}

.input-placeholder {
  color: #B4B9C0;
}

/* ============ 须知 ============ */
.notice-list {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  margin-top: 18rpx;
}

.notice-item {
  font-size: 23rpx;
  color: #6B7280;
  line-height: 1.65;
  padding-left: 24rpx;
  position: relative;
}

.notice-item::before {
  content: '';
  position: absolute;
  left: 0;
  top: 14rpx;
  width: 8rpx;
  height: 8rpx;
  border-radius: 4rpx;
  background-color: #D5D0C4;
}

.item-bold {
  font-weight: 600;
  color: #4A5058;
  margin-right: 12rpx;
}

/* ============ 底部兑换条 ============ */
.fixed-bottom-bar {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  background-color: #FFFFFF;
  padding: 18rpx 32rpx calc(18rpx + env(safe-area-inset-bottom, 0px));
  box-shadow: 0 -6rpx 24rpx rgba(29, 33, 41, 0.06);
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1rpx solid #ECE9E2;
  z-index: 100;
}

.cost-summary {
  display: flex;
  flex-direction: column;
  gap: 2rpx;
}

.cost-label {
  font-size: 20rpx;
  color: #9AA1AB;
}

.cost-number {
  font-size: 38rpx;
  font-weight: 700;
  color: #A06A17;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.cost-unit {
  font-size: 21rpx;
  font-weight: 400;
  color: #9AA1AB;
  margin-left: 6rpx;
}

.exchange-submit-btn {
  background-color: #0E6A4E;
  color: #FFFFFF;
  font-size: 28rpx;
  font-weight: 600;
  border-radius: 999rpx;
  padding: 0 56rpx;
  height: 84rpx;
  line-height: 84rpx;
  margin: 0;
  border: none;
}

.exchange-submit-btn::after {
  border: none;
}

.exchange-submit-btn:active {
  background-color: #0B563F;
}

.exchange-submit-btn[disabled] {
  background-color: #D8D4CA;
  color: #FFFFFF;
}

/* ============ 成功弹窗 ============ */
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

.modal-card {
  background: #FFFFFF;
  border-radius: 28rpx;
  padding: 48rpx 40rpx 40rpx;
  width: 100%;
  max-width: 600rpx;
  text-align: center;
}

.success-icon-box {
  width: 108rpx;
  height: 108rpx;
  border-radius: 50%;
  background-color: #E4F0EB;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 20rpx;
}

.success-title {
  font-size: 36rpx;
  font-weight: 700;
  color: #1D2129;
  margin-bottom: 10rpx;
}

.success-sub {
  font-size: 23rpx;
  color: #8A9099;
  line-height: 1.5;
}

.pickup-code-display {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 48rpx;
  letter-spacing: 8rpx;
  font-weight: 700;
  color: #0E6A4E;
  background-color: #F3F8F5;
  border: 2rpx dashed #A9C8BC;
  border-radius: 14rpx;
  padding: 24rpx;
  margin: 30rpx 0 36rpx;
}

.modal-btns {
  display: flex;
  gap: 16rpx;
}

.modal-btn {
  flex: 1;
  height: 84rpx;
  line-height: 84rpx;
  font-size: 27rpx;
  border-radius: 16rpx;
  margin: 0;
}

.modal-btn::after {
  border: none;
}

.modal-btn.outline {
  background: #F5F3EE;
  color: #4A5058;
}

.modal-btn.primary {
  background: #0E6A4E;
  color: #FFFFFF;
  font-weight: 600;
}
</style>
