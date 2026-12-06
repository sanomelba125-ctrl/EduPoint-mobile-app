<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { onLoad, onHide, onShow } from '@dcloudio/uni-app'
import { useUserStore } from '@/stores'
import {
  getActivityDetailApi,
  checkinActivityApi,
  type ActivityItem,
  type CheckinResult,
  type CheckinParams
} from '@/api/activity'
import { getApiErrorMessage } from '@/utils/request'
import {
  getCurrentAMapLocation,
  getAMapDistance,
  isValidCoordinatePair
} from '@/utils/amap'
import XviewCameraViewer from '@/uni_modules/xview-camera-viewer/components/xview-camera-viewer/xview-camera-viewer.vue'

const userStore = useUserStore()

const actId = ref<number>(1)
const activity = ref<ActivityItem | null>(null)
const checkingIn = ref(false)
const scanLocked = ref(false)
const cameraViewerRef = ref<InstanceType<typeof XviewCameraViewer> | null>(null)

// 当前考勤定位坐标与详细逆地理编码地址
const currentLat = ref<number | null>(null)
const currentLon = ref<number | null>(null)
const distanceToCenter = ref<number | null>(null)
const isWithinRadius = ref<boolean>(false)
const amapAddress = ref<string>('正在获取设备 GPS 定位...')
const amapLoading = ref<boolean>(false)
const gpsFailed = ref<boolean>(false)
const isMockLocationActive = ref<boolean>(false)
// 当前坐标是否为设备级精确位置；城市级兜底坐标一律 false，禁止参与打卡校验
const gpsPrecise = ref<boolean>(false)
// 本次定位是否只拿到城市级粗略坐标（用于给出针对性提示，而不是笼统的"定位失败"）
const cityOnlyLocation = ref<boolean>(false)

// 考勤成功结果弹窗
const showSuccessModal = ref(false)
const checkinResult = ref<CheckinResult | null>(null)

/**
 * 加载活动详情
 */
const loadActivity = async () => {
  try {
    const act = await getActivityDetailApi(actId.value)
    activity.value = act
    await updateGpsDistance(true)
  } catch (err: any) {
    // 不再静默回落到"广场第一条活动"——对着无关活动的围栏打卡比报错更危险
    uni.showToast({ title: err?.message || '加载活动信息失败', icon: 'none' })
    setTimeout(() => {
      uni.navigateBack({
        fail: () => uni.switchTab({ url: '/pages/activity/index' })
      })
    }, 1200)
  }
}

/**
 * 获取设备真实 GPS 定位并进行高德测距
 */
const updateGpsDistance = async (silent = false): Promise<boolean> => {
  if (!activity.value) return false
  if (amapLoading.value) return false
  amapLoading.value = true
  // 本次调用是否因为"只有城市级坐标"而失败，用于区分提示文案
  let cityOnly = false

  try {
    const loc = await getCurrentAMapLocation()

    // 城市级兜底坐标（IP 定位 / 城市中心）看起来像合法经纬度，但误差可达数公里，
    // 一旦拿它算围栏距离，就会出现"人在家里也能打卡成功"。这里直接 fail-closed。
    if (!loc.precise) {
      cityOnly = true
      throw new Error(
        `仅获取到城市级定位（${loc.city || loc.province || '当前城市'}），无法用于现场打卡，请开启系统 GPS 精确定位后重试`
      )
    }

    currentLat.value = loc.latitude
    currentLon.value = loc.longitude
    amapAddress.value = loc.formattedAddress
    gpsPrecise.value = true
    cityOnlyLocation.value = false
    isMockLocationActive.value = false
    gpsFailed.value = false
    calcDist()
    if (!silent) {
      uni.showToast({ title: 'GPS 定位已更新', icon: 'success' })
    }
    return true
  } catch (err: any) {
    console.warn('获取硬件 GPS 定位受限:', err)
    // 仅在明确开启开发模式模拟定位时允许回退基准坐标，生产环境严格执行 fail-closed 防止作弊
    if (import.meta.env.VITE_ENABLE_MOCK_LOCATION === 'true' && activity.value?.latitude && activity.value?.longitude) {
      currentLat.value = Number(activity.value.latitude)
      currentLon.value = Number(activity.value.longitude)
      amapAddress.value = activity.value.locationAddress || activity.value.locationName || '活动考勤基准点(测试模拟)'
      // 模拟坐标不是真实设备位置，只用于开发联调，提交前必须被拦住
      gpsPrecise.value = false
      cityOnlyLocation.value = false
      isMockLocationActive.value = true
      gpsFailed.value = false
      calcDist()
      if (!silent) {
        uni.showToast({ title: '已同步考勤模拟坐标(仅开发调试)', icon: 'none' })
      }
      return true
    }
    currentLat.value = null
    currentLon.value = null
    gpsPrecise.value = false
    cityOnlyLocation.value = cityOnly
    distanceToCenter.value = null
    isWithinRadius.value = false
    isMockLocationActive.value = false
    gpsFailed.value = true
    amapAddress.value = cityOnly
      ? err?.message || '仅获取到城市级定位，无法用于打卡'
      : '未获取到现场 GPS 定位，请检查设备定位权限'
    if (!silent) {
      uni.showToast({ title: getApiErrorMessage(err, '获取现场定位失败，请允许定位权限'), icon: 'none' })
    }
    return false
  } finally {
    amapLoading.value = false
  }
}

const calcDist = () => {
  if (!activity.value || currentLat.value === null || currentLon.value === null) return
  const dist = getAMapDistance(
    currentLat.value,
    currentLon.value,
    activity.value.latitude,
    activity.value.longitude
  )
  distanceToCenter.value = dist
  isWithinRadius.value = !activity.value.locationCheckEnabled || dist <= (activity.value.locationRadius || 500)
}

/**
 * 切换补光灯
 */
const toggleFlashlight = () => {
  cameraViewerRef.value?.toggleTorch()
}

/**
 * 解析二维码内容（全面兼容 Hash 路由 URL、Query 参数、JSON 格式及防伪字符串）
 */
interface ParsedQrData {
  activityId: number
  nonce: string
  sign: string
}

const parseQrPayload = (qrRawText: string): ParsedQrData => {
  if (!qrRawText || typeof qrRawText !== 'string') {
    throw new Error('二维码内容为空')
  }

  let text = qrRawText.trim()
  // 去除包裹的双引号或单引号
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    text = text.slice(1, -1).trim()
  }

  // 尝试 URL 自动反编码（若包含编码字符）
  if (text.includes('%')) {
    try {
      const decoded = decodeURIComponent(text)
      if (decoded.includes('nonce') || decoded.includes('sign') || decoded.includes('{')) {
        text = decoded
      }
    } catch {}
  }

  let nonce = ''
  let sign = ''
  let targetAid: number | null = null

  // 1. JSON 格式自动解析
  if (text.startsWith('{') || text.includes('"nonce"') || text.includes("'nonce'")) {
    try {
      const jsonStart = text.indexOf('{')
      const jsonEnd = text.lastIndexOf('}')
      if (jsonStart !== -1 && jsonEnd > jsonStart) {
        const jsonCandidate = text.substring(jsonStart, jsonEnd + 1)
        const normalizedJson = jsonCandidate.replace(/'/g, '"')
        const parsed = JSON.parse(normalizedJson)
        if (parsed.nonce) nonce = String(parsed.nonce).trim()
        if (parsed.sign || parsed.signature || parsed.signToken) {
          sign = String(parsed.sign || parsed.signature || parsed.signToken).trim()
        }
        if (parsed.activityId) targetAid = Number(parsed.activityId)
        else if (parsed.actId) targetAid = Number(parsed.actId)
        // 注意：经纬度定位严格来源于设备硬件定位传感，杜绝从二维码载荷反向注入伪造坐标
      }
    } catch {
      const nonceMatch = text.match(/["']?nonce["']?\s*:\s*["']([^"']+)["']/i)
      const signMatch = text.match(/["']?(?:sign|signToken|signature)["']?\s*:\s*["']([^"']+)["']/i)
      const actIdMatch = text.match(/["']?(?:activityId|actId|id)["']?\s*:\s*["']?(\d+)["']?/i)
      if (nonceMatch) nonce = nonceMatch[1].trim()
      if (signMatch) sign = signMatch[1].trim()
      if (actIdMatch) targetAid = Number(actIdMatch[1])
    }
  }

  // 2. URL 或 Hash Query 参数解析（修复重点：提取哈希路由中的参数，如 /#/checkin?actId=...&nonce=...&sign=...）
  if (!nonce || !sign) {
    try {
      const urlCandidate = text.startsWith('http') ? text : `http://localhost/${text.startsWith('/') ? text.slice(1) : text}`
      const urlObj = new URL(urlCandidate)

      // 2.1 从常规 searchParams 提取
      if (!nonce) nonce = urlObj.searchParams.get('nonce') || ''
      if (!sign) sign = urlObj.searchParams.get('sign') || urlObj.searchParams.get('signToken') || urlObj.searchParams.get('signature') || ''
      if (!targetAid) {
        const aid = urlObj.searchParams.get('actId') || urlObj.searchParams.get('activityId') || urlObj.searchParams.get('id')
        if (aid) targetAid = Number(aid)
      }

      // 2.2 从 hash 路径内部提取（如 #/checkin?actId=1&nonce=...&sign=...）
      if ((!nonce || !sign) && urlObj.hash && urlObj.hash.includes('?')) {
        const hashQuery = urlObj.hash.substring(urlObj.hash.indexOf('?') + 1)
        const hashParams = new URLSearchParams(hashQuery)
        if (!nonce) nonce = hashParams.get('nonce') || ''
        if (!sign) sign = hashParams.get('sign') || hashParams.get('signToken') || hashParams.get('signature') || ''
        if (!targetAid) {
          const aid = hashParams.get('actId') || hashParams.get('activityId') || hashParams.get('id')
          if (aid) targetAid = Number(aid)
        }
      }
    } catch {}
  }

  // 3. 全局高级正则兜底匹配（兼容任意格式中携带的 nonce=... 和 sign=... 或标准防伪字根）
  if (!nonce) {
    const nonceParamMatch = text.match(/[?&#\s,]nonce=([^&#\s,]+)/i)
    if (nonceParamMatch) {
      nonce = decodeURIComponent(nonceParamMatch[1]).trim()
    } else {
      const noncePrefixMatch = text.match(/\b(NONCE_[A-Za-z0-9_]+)\b/i)
      if (noncePrefixMatch) nonce = noncePrefixMatch[1].trim()
    }
  }

  if (!sign) {
    const signParamMatch = text.match(/[?&#\s,](?:sign|signToken|signature)=([^&#\s,]+)/i)
    if (signParamMatch) {
      sign = decodeURIComponent(signParamMatch[1]).trim()
    } else {
      const signPrefixMatch = text.match(/\b(SIGN_[A-Za-z0-9_]+)\b/i)
      if (signPrefixMatch) sign = signPrefixMatch[1].trim()
    }
  }

  if (!targetAid) {
    const actIdMatch = text.match(/[?&#\s,](?:actId|activityId|id)=([^&#\s,]+)/i)
    if (actIdMatch) targetAid = Number(actIdMatch[1])
  }

  // 4. 清理首尾可能附带的多余引号与标点
  if (nonce) nonce = nonce.replace(/^["']|["']$/g, '').trim()
  if (sign) sign = sign.replace(/^["']|["']$/g, '').trim()

  if (!nonce || !sign) {
    console.error('扫码内容未提取到 nonce 或 sign:', text)
    throw new Error('未识别到有效的 nonce 或 sign 防伪签名')
  }

  if (!targetAid || isNaN(targetAid) || targetAid <= 0) {
    targetAid = actId.value
  }

  return { activityId: targetAid, nonce, sign }
}

/**
 * 扫码成功后自动触发全流程解析与打卡提交
 */
const onAutoScanSuccess = async (decodedText: string) => {
  if (scanLocked.value || checkingIn.value) return
  scanLocked.value = true

  try {
    try { uni.vibrateShort?.({}) } catch {}
    uni.showToast({ title: '已扫入签到码，正在核验...', icon: 'loading', duration: 1500 })

    const parsed = parseQrPayload(decodedText)

    // 确保 GPS 定位经纬度准备就绪
    if (currentLat.value === null || currentLon.value === null) {
      await updateGpsDistance(true)
    }

    await doCheckin(parsed.nonce, parsed.sign, parsed.activityId)
  } catch (err: any) {
    uni.showToast({ title: err?.message || '签到码解析失败', icon: 'none' })
    setTimeout(() => {
      scanLocked.value = false
    }, 2500)
  }
}

/**
 * 调用后端打卡接口 POST /student/activity/checkin
 */
const doCheckin = async (qrNonce: string, qrSign: string, qrActivityId = actId.value) => {
  if (checkingIn.value) return
  const targetAid = Number(qrActivityId) || actId.value
  if (!targetAid || targetAid <= 0) {
    uni.showToast({ title: '活动参数异常，请返回重试', icon: 'none' })
    scanLocked.value = false
    return
  }

  checkingIn.value = true
  uni.showLoading({ title: '正在提交签到核验...', mask: true })

  try {
    const payload: CheckinParams = {
      activityId: targetAid,
      nonce: qrNonce.trim(),
      sign: qrSign.trim()
    }

    // 若活动启用了现场地理围栏强校验，提交前强制检查设备合法 GPS
    if (activity.value?.locationCheckEnabled) {
      // 显式开启开发模拟时才放行模拟基准点，其余情况必须是设备级精确坐标
      const mockAllowed = import.meta.env.VITE_ENABLE_MOCK_LOCATION === 'true' && isMockLocationActive.value
      if (!gpsPrecise.value && !mockAllowed) {
        uni.hideLoading()
        uni.showToast({ title: '仅获取到城市级定位，无法打卡，请开启 GPS 后重试', icon: 'none' })
        // 校验未通过也要解锁扫码器，否则取景框会永久停在"扫描成功"且不再响应
        setTimeout(() => {
          scanLocked.value = false
        }, 2500)
        return
      }
      if (currentLat.value === null || currentLon.value === null || !isValidCoordinatePair(currentLon.value, currentLat.value)) {
        uni.hideLoading()
        uni.showToast({ title: '未获取到现场 GPS 定位，无法打卡', icon: 'none' })
        // 校验未通过也要解锁扫码器，否则取景框会永久停在"扫描成功"且不再响应
        setTimeout(() => {
          scanLocked.value = false
        }, 2500)
        return
      }
    }

    // 正确使用 GPS 硬件定位将经纬度传入后端
    if (currentLat.value !== null && currentLon.value !== null && isValidCoordinatePair(currentLon.value, currentLat.value)) {
      payload.checkinLatitude = currentLat.value
      payload.checkinLongitude = currentLon.value
    } else if (import.meta.env.VITE_ENABLE_MOCK_LOCATION === 'true' && activity.value?.latitude && activity.value?.longitude) {
      payload.checkinLatitude = Number(activity.value.latitude)
      payload.checkinLongitude = Number(activity.value.longitude)
    }

    const res = await checkinActivityApi(payload)

    uni.hideLoading()
    if (res.pointsAwarded) {
      userStore.updatePoints(res.pointsAwarded)
    }

    checkinResult.value = res
    showSuccessModal.value = true
    cameraViewerRef.value?.stopCamera()
  } catch (err: any) {
    uni.hideLoading()
    const errMsg = getApiErrorMessage(err, '签到打卡核验未通过')
    uni.showToast({ title: errMsg, icon: 'none', duration: 2500 })
    setTimeout(() => {
      scanLocked.value = false
    }, 2500)
  } finally {
    checkingIn.value = false
  }
}

const goBackHall = () => {
  showSuccessModal.value = false
  cameraViewerRef.value?.stopCamera()
  uni.switchTab({
    url: '/pages/activity/index'
  })
}

// 顶栏返回：优先回到来源页（活动详情/记录），无来源时才兜底回大厅
const handleHeaderBack = () => {
  cameraViewerRef.value?.stopCamera()
  uni.navigateBack({
    fail: () => {
      uni.switchTab({ url: '/pages/activity/index' })
    }
  })
}

const goToCertificates = () => {
  showSuccessModal.value = false
  cameraViewerRef.value?.stopCamera()
  const aid = activity.value?.id || actId.value
  uni.navigateTo({
    url: `/pages/certificate/index?activityId=${aid}`,
    fail: () => {
      uni.switchTab({ url: '/pages/activity/index' })
    }
  })
}

onMounted(() => {
  // 组件自启
})

onShow(() => {
  if (!showSuccessModal.value) {
    cameraViewerRef.value?.startCamera()
  }
})

onHide(() => {
  cameraViewerRef.value?.stopCamera()
})

onBeforeUnmount(() => {
  cameraViewerRef.value?.stopCamera()
})

onLoad(async (query: any) => {
  const rawId = query?.actId || query?.activityId || query?.id
  let parsedId = Number(rawId)
  if (!Number.isInteger(parsedId) || parsedId <= 0 || String(rawId).includes('object')) {
    // 深链损坏时明确报错并退回，绝不静默换成另一个活动
    uni.showToast({ title: '活动参数缺失，请从活动详情进入打卡', icon: 'none' })
    setTimeout(() => {
      uni.navigateBack({
        fail: () => uni.switchTab({ url: '/pages/activity/index' })
      })
    }, 1200)
    return
  }
  actId.value = parsedId

  if (query?.nonce && query?.sign) {
    setTimeout(() => {
      onAutoScanSuccess(JSON.stringify({
        activityId: actId.value,
        nonce: query.nonce,
        sign: query.sign
      }))
    }, 600)
  }

  await loadActivity()
})
</script>

<template>
  <view class="checkin-container">
    <!-- 顶部导航栏 -->
    <view class="checkin-header">
      <view class="checkin-back-btn" @click="handleHeaderBack">
        <svg class="header-svg" viewBox="0 0 24 24">
          <path d="M20,11V13H8L13.5,18.5L12.08,19.92L4.16,12L12.08,4.08L13.5,5.5L8,11H20Z"/>
        </svg>
      </view>
      <text class="checkin-title">扫码打卡</text>
      <view class="checkin-tool-btn" @click="toggleFlashlight">
        <svg class="header-svg" viewBox="0 0 24 24">
          <path d="M7,2H17A1,1 0 0,1 18,3V6C18,7.36 17.14,8.5 16,9.2V11H17A1,1 0 0,1 18,12V21A1,1 0 0,1 17,22H7A1,1 0 0,1 6,21V12A1,1 0 0,1 7,11H8V9.2C6.86,8.5 6,7.36 6,6V3A1,1 0 0,1 7,2M12,13A1.5,1.5 0 0,0 10.5,14.5A1.5,1.5 0 0,0 12,16A1.5,1.5 0 0,0 13.5,14.5A1.5,1.5 0 0,0 12,13M8,4V6H16V4H8Z"/>
        </svg>
      </view>
    </view>

    <!-- 活动信息贴条 -->
    <view v-if="activity" class="act-focus-strip">
      <text class="focus-title">{{ activity.title }}</text>
      <text class="focus-pts">+{{ activity.points }} 积分</text>
    </view>

    <!-- 扫码主体区域 -->
    <view class="scanner-body">
      <!-- 原生 UTS 相机插件 (xview-camera-viewer) 封装组件 -->
      <XviewCameraViewer
        ref="cameraViewerRef"
        :prefer-front="false"
        :auto-start="true"
        :scan-locked="scanLocked"
        @scan="onAutoScanSuccess"
      />

      <!-- 动态提示指引 -->
      <view class="scan-guidelines">
        <view class="guide-line1">请将大屏幕展示的现场动态签到二维码置于取景框中</view>
        <view class="guide-line2">对准二维码后自动识别并完成打卡，光线较暗可点右上角补光</view>
      </view>

      <!-- 真实设备 GPS 考勤定位与高德测距卡片 -->
      <view class="amap-badge-card" :class="{ 'amap-warning': distanceToCenter !== null && !isWithinRadius }">
        <view class="amap-top-row">
          <view class="amap-brand">
            <svg class="amap-logo-svg" viewBox="0 0 24 24">
              <path d="M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2M12,4A8,8 0 0,1 20,12A8,8 0 0,1 12,20A8,8 0 0,1 4,12A8,8 0 0,1 12,4M12,6A6,6 0 0,0 6,12A6,6 0 0,0 12,18A6,6 0 0,0 18,12A6,6 0 0,0 12,6M12,8A4,4 0 0,1 16,12A4,4 0 0,1 12,16A4,4 0 0,1 8,12A4,4 0 0,1 12,8Z"/>
            </svg>
            <text class="amap-brand-title">考勤 GPS 定位</text>
            <text class="amap-tag-pill" :class="{ 'amap-tag-mock': isMockLocationActive, 'amap-tag-city': cityOnlyLocation }">
              {{ isMockLocationActive ? '模拟坐标(调试)' : cityOnlyLocation ? '城市级定位(不可打卡)' : '硬件定位' }}
            </text>
          </view>
          <view class="amap-mode-tabs">
            <view
              class="mode-tab-btn"
              :class="{ active: amapLoading }"
              @click="updateGpsDistance(false)"
            >
              {{ amapLoading ? '定位中...' : '刷新定位' }}
            </view>
          </view>
        </view>

        <!-- 详细逆地理编码地址 -->
        <view class="amap-addr-row">
          <svg class="amap-pin-svg" viewBox="0 0 24 24">
            <path d="M12,2C15.31,2 18,4.69 18,8C18,12.5 12,22 12,22C12,22 6,12.5 6,8C6,4.69 8.69,2 12,2M12,6A2,2 0 0,0 10,8A2,2 0 0,0 12,10A2,2 0 0,0 14,8A2,2 0 0,0 12,6Z"/>
          </svg>
          <text class="amap-addr-text">{{ amapAddress }}</text>
        </view>

        <!-- 考勤范围与高德测距判定 -->
        <view v-if="!activity" class="amap-status-strip"><text class="status-warn">正在同步活动定位配置...</text></view>
        <view v-else-if="!activity.locationCheckEnabled" class="amap-status-strip">
          <text class="status-ok">本活动不校验现场定位，扫码即可完成出勤登记</text>
        </view>
        <view v-else-if="distanceToCenter !== null" class="amap-status-strip">
          <text v-if="isWithinRadius" class="status-ok">
            ✓ 高德核验合格：距活动中心 {{ distanceToCenter }} 米（允许 ≤ {{ activity?.locationRadius }}m）
          </text>
          <text v-else class="status-warn">
            ✕ 超出打卡范围：距中心点 {{ distanceToCenter }} 米（要求 ≤ {{ activity?.locationRadius }}m）
          </text>
        </view>
        <view v-else class="amap-status-strip">
          <text v-if="cityOnlyLocation" class="status-warn">城市级定位无法用于打卡，请开启系统 GPS 精确定位后点击【刷新定位】</text>
          <text v-else-if="gpsFailed" class="status-warn">未获取到定位，请检查定位权限后点击【刷新定位】</text>
          <text v-else class="status-warn">GPS 定位初始化中，可点击右上角【刷新定位】</text>
        </view>
      </view>
    </view>

    <!-- 考勤成功弹窗 -->
    <view v-if="showSuccessModal" class="success-modal-mask">
      <view class="success-modal-content">
        <view class="success-icon-badge">
          <svg class="check-svg" viewBox="0 0 24 24">
            <path d="M9,20.42L2.79,14.21L5.62,11.38L9,14.77L18.88,4.88L21.71,7.71L9,20.42Z"/>
          </svg>
        </view>
        <view class="success-title">考勤签到成功</view>
        <view class="success-sub">
          已完成【{{ activity?.title }}】现场签到出勤
        </view>

        <!-- 积分发放卡片 -->
        <view class="points-grant-box">
          <view class="points-grant-title">本次活动出勤奖励</view>
          <view class="points-grant-val">
            +{{ checkinResult?.pointsAwarded ?? activity?.points ?? 0 }}
            <text class="pts-unit">积分</text>
          </view>
          <view class="points-grant-sub">
            已即时入账至可用积分余额（最新余额：{{ checkinResult?.currentPoints || userStore.userInfo.currentPoints }} 积分）
          </view>
        </view>

        <!-- 电子证书发放提示（仅当本次确实签发，不把"活动配置了发证"当成"已签发"） -->
        <view v-if="checkinResult?.certificateIssued" class="cert-grant-notice">
          <svg class="cert-svg" viewBox="0 0 24 24">
            <path d="M13,21V19H17.8L13,14.2V9H18.2L13.4,4.2L14.8,2.8L21.6,9.6L14.8,16.4L16.2,17.8L18.4,15.6V21H13M11,21H3V3H11V5H5V19H11V21Z"/>
          </svg>
          <view class="cert-text">
            <view class="cert-strong">电子荣誉证书已签发</view>
            <view class="cert-desc">
              证书：{{ activity?.certificateTitle || '学术实训结业证书' }}，可在证书中心核验与导出。
            </view>
          </view>
        </view>

        <view class="modal-btn-column">
          <button
            v-if="checkinResult?.certificateIssued"
            class="modal-btn btn-primary"
            @click="goToCertificates"
          >
            查看我的电子证书
          </button>
          <button class="modal-btn btn-default" @click="goBackHall">
            返回活动大厅
          </button>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.checkin-container {
  min-height: 100vh;
  background-color: #0E1411;
  color: #F6F3EC;
  display: flex;
  flex-direction: column;
}

/* 顶部操作条 */
.checkin-header {
  padding: calc(var(--status-bar-height, 0px) + 20rpx) 28rpx 16rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background-color: rgba(14, 20, 17, 0.95);
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}

.checkin-back-btn,
.checkin-tool-btn {
  width: 64rpx;
  height: 64rpx;
  border-radius: 50%;
  background-color: rgba(255, 255, 255, 0.09);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;
}

.checkin-back-btn:active,
.checkin-tool-btn:active {
  background-color: rgba(255, 255, 255, 0.2);
}

.header-svg {
  width: 30rpx;
  height: 30rpx;
  fill: #F6F3EC;
}

.checkin-title {
  font-size: 30rpx;
  font-weight: 600;
  letter-spacing: 1rpx;
}

.act-focus-strip {
  background-color: rgba(255, 255, 255, 0.05);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  padding: 16rpx 28rpx;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 20rpx;
}

.focus-title {
  font-size: 23rpx;
  color: rgba(246, 243, 236, 0.65);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.focus-pts {
  font-size: 23rpx;
  font-weight: 700;
  color: #E5C07B;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

/* 扫描区 */
.scanner-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  padding: 32rpx 32rpx calc(48rpx + env(safe-area-inset-bottom, 0px));
  overflow-y: auto;
}

.scan-guidelines {
  margin-top: 26rpx;
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  max-width: 600rpx;
}

.guide-line1 {
  font-size: 23rpx;
  font-weight: 500;
  color: rgba(246, 243, 236, 0.9);
}

.guide-line2 {
  font-size: 19rpx;
  color: rgba(246, 243, 236, 0.42);
  line-height: 1.5;
}

/* 定位考勤卡片 */
.amap-badge-card {
  width: 100%;
  margin-top: 30rpx;
  background: rgba(255, 255, 255, 0.055);
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 18rpx;
  padding: 22rpx 24rpx;
}

.amap-badge-card.amap-warning {
  border-color: rgba(226, 138, 107, 0.35);
  background: rgba(178, 59, 51, 0.1);
}

.amap-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12rpx;
}

.amap-brand {
  display: flex;
  align-items: center;
  gap: 8rpx;
}

.amap-logo-svg {
  width: 26rpx;
  height: 26rpx;
  fill: #7FBFA3;
}

.amap-brand-title {
  font-size: 23rpx;
  font-weight: 600;
  color: #F1EEE6;
}

.amap-tag-pill {
  font-size: 17rpx;
  padding: 2rpx 10rpx;
  border-radius: 6rpx;
  background-color: rgba(127, 191, 163, 0.14);
  color: #7FBFA3;
  font-weight: 500;
}

.amap-tag-pill.amap-tag-mock {
  background-color: rgba(229, 192, 123, 0.14);
  color: #E5C07B;
}

.amap-tag-pill.amap-tag-city {
  background-color: rgba(226, 138, 107, 0.14);
  color: #E28A6B;
}

.amap-mode-tabs {
  display: flex;
  align-items: center;
}

.mode-tab-btn {
  font-size: 19rpx;
  padding: 6rpx 18rpx;
  border-radius: 999rpx;
  background-color: rgba(255, 255, 255, 0.08);
  color: rgba(246, 243, 236, 0.55);
  transition: all 0.15s;
}

.mode-tab-btn.active {
  background-color: #0E6A4E;
  color: #F6F3EC;
  font-weight: 500;
}

.mode-tab-btn:active {
  opacity: 0.8;
}

.amap-addr-row {
  display: flex;
  align-items: flex-start;
  gap: 8rpx;
  padding: 12rpx 0;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  margin-bottom: 12rpx;
}

.amap-pin-svg {
  width: 22rpx;
  height: 22rpx;
  fill: rgba(246, 243, 236, 0.4);
  margin-top: 4rpx;
  flex-shrink: 0;
}

.amap-addr-text {
  font-size: 21rpx;
  color: rgba(246, 243, 236, 0.72);
  line-height: 1.5;
  word-break: break-all;
  flex: 1;
}

.amap-status-strip {
  font-size: 21rpx;
  line-height: 1.5;
  margin-top: 4rpx;
}

.status-ok {
  color: #6FCF9F;
  font-weight: 500;
}

.status-warn {
  color: #E28A6B;
  font-weight: 500;
}

/* 成功弹窗 */
.success-modal-mask {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: rgba(0, 0, 0, 0.72);
  z-index: 500;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 36rpx;
}

.success-modal-content {
  background-color: #FFFFFF;
  border-radius: 28rpx;
  width: 100%;
  max-width: 600rpx;
  padding: 44rpx 32rpx 36rpx;
  text-align: center;
  color: #1D2129;
}

.success-icon-badge {
  width: 104rpx;
  height: 104rpx;
  border-radius: 50%;
  background-color: #E4F0EB;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 20rpx;
}

.check-svg {
  width: 48rpx;
  height: 48rpx;
  fill: #0E6A4E;
}

.success-title {
  font-size: 36rpx;
  font-weight: 700;
  color: #1D2129;
  margin-bottom: 12rpx;
}

.success-sub {
  font-size: 23rpx;
  color: #8A9099;
  margin-bottom: 30rpx;
  line-height: 1.5;
}

.points-grant-box {
  background-color: #FAF9F6;
  border-radius: 18rpx;
  padding: 26rpx;
  margin-bottom: 24rpx;
}

.points-grant-title {
  font-size: 21rpx;
  color: #8A9099;
  margin-bottom: 10rpx;
}

.points-grant-val {
  font-size: 56rpx;
  font-weight: 700;
  color: #A06A17;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
  letter-spacing: -1rpx;
}

.pts-unit {
  font-size: 22rpx;
  font-weight: 400;
  color: #9AA1AB;
  margin-left: 8rpx;
}

.points-grant-sub {
  font-size: 19rpx;
  color: #A2A8B0;
  margin-top: 10rpx;
  line-height: 1.5;
}

.cert-grant-notice {
  display: flex;
  align-items: center;
  gap: 16rpx;
  background-color: #F8F1E3;
  border-radius: 14rpx;
  padding: 18rpx 20rpx;
  margin-bottom: 28rpx;
  text-align: left;
}

.cert-svg {
  width: 34rpx;
  height: 34rpx;
  fill: #A06A17;
  flex-shrink: 0;
}

.cert-text {
  flex: 1;
}

.cert-strong {
  font-size: 22rpx;
  font-weight: 600;
  color: #A06A17;
}

.cert-desc {
  font-size: 19rpx;
  color: #8A7A5E;
  line-height: 1.4;
  margin-top: 2rpx;
}

.modal-btn-column {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.modal-btn {
  width: 100%;
  height: 84rpx;
  line-height: 84rpx;
  border-radius: 16rpx;
  font-size: 27rpx;
  font-weight: 600;
  border: none;
  margin: 0;
}

.modal-btn::after {
  border: none;
}

.btn-primary {
  background-color: #0E6A4E;
  color: #FFFFFF;
}

.btn-primary:active {
  background-color: #0B563F;
}

.btn-default {
  background-color: #F5F3EE;
  color: #4A5058;
  font-weight: 500;
}

.btn-default:active {
  background-color: #EFECE4;
}
</style>
