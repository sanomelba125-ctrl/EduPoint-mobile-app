import { useUserStore } from '@/stores/user'
import { getStudentProfileApi } from '@/api/auth'
import type { ApiError } from '@/utils/request'

type WsConnectionState = 'IDLE' | 'CONNECTING' | 'OPEN'

let socketTask: UniApp.SocketTask | null = null
let connectionState: WsConnectionState = 'IDLE'
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let heartbeatTimer: ReturnType<typeof setInterval> | null = null
let reconnectAttempts = 0
const MAX_RECONNECT_ATTEMPTS = 5
const HEARTBEAT_INTERVAL_MS = 30000
const WS_HEARTBEAT_PING = 'ping'
const WS_HEARTBEAT_PONG = 'pong'
let isManualClose = false
let hasOpenedInCurrentAttempt = false
let awaitingPong = false
let connectionEpoch = 0

/**
 * 子协议标记，必须与后端 WebSocketConstants.PROTOCOL_MARKER 保持一致。
 * 浏览器 WebSocket 无法自定义请求头，因此用 [标记, token] 两个子协议把登录凭据带给服务端。
 */
const WS_SUB_PROTOCOL_MARKER = 'satoken'

function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
}

function startHeartbeat(
  epoch: number,
  currentTask: UniApp.SocketTask,
  studentId: number | string
) {
  stopHeartbeat()
  heartbeatTimer = setInterval(() => {
    if (epoch !== connectionEpoch || socketTask !== currentTask || connectionState !== 'OPEN') {
      stopHeartbeat()
      return
    }
    if (awaitingPong) {
      console.warn('[Mobile WS] 上一周期未收到 pong 响应，判定连接半开假死并重连')
      handleConnectionDrop(epoch, studentId, false, true)
      return
    }
    awaitingPong = true
    currentTask.send({
      data: WS_HEARTBEAT_PING,
      fail: (err) => {
        if (epoch !== connectionEpoch || socketTask !== currentTask) return
        console.warn('[Mobile WS] 心跳发送失败，主动断连重连:', err)
        handleConnectionDrop(epoch, studentId, false, true)
      }
    })
  }, HEARTBEAT_INTERVAL_MS)
}

/**
 * 获取当前环境的 WebSocket 服务器连接地址
 */
function getWebSocketUrl(studentId: number | string): string {
  // 若在 H5 环境下，直接通过当前域名端口 (由 Nginx 反向代理 WebSocket)
  // #ifdef H5
  if (typeof window !== 'undefined' && window.location) {
    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${wsProto}//${window.location.host}/api/ws/student/${studentId}`
  }
  // #endif

  // 非 H5 (小程序 / App): 优先从本地配置或环境变量提取 WS 基地址
  const customWs = uni.getStorageSync('ws_base_url')
  if (customWs) {
    return `${customWs}/student/${studentId}`
  }
  if (import.meta.env.VITE_APP_WS_URL) {
    return `${import.meta.env.VITE_APP_WS_URL}/student/${studentId}`
  }
  const appBaseUrl = import.meta.env.VITE_APP_BASE_URL as string
  if (appBaseUrl && appBaseUrl.startsWith('http')) {
    const wsBase = appBaseUrl.replace(/^http/, 'ws').replace(/\/api\/?$/, '/api/ws')
    return `${wsBase}/student/${studentId}`
  }

  return `ws://localhost:8080/api/ws/student/${studentId}`
}

/**
 * 启动学生端 WebSocket 实时推送连接
 */
export function initStudentWebSocket(studentId?: number | string | null) {
  const userStore = useUserStore()
  const uid = studentId || userStore.userInfo?.id
  if (!uid || !userStore.isLoggedIn) return

  // 握手必须携带登录凭据，缺失时直接跳过，避免反复发起必然被拒绝的连接
  const token = uni.getStorageSync('student_token')
  if (!token) {
    console.warn('[Mobile WS] 未获取到登录凭据，跳过实时推送连接')
    return
  }

  if (connectionState === 'CONNECTING' || connectionState === 'OPEN') {
    return
  }

  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }

  const epoch = ++connectionEpoch
  connectionState = 'CONNECTING'
  isManualClose = false
  hasOpenedInCurrentAttempt = false
  awaitingPong = false

  const url = getWebSocketUrl(uid)
  console.log('[Mobile WS] 正在连接:', url)

  let currentTask: UniApp.SocketTask | null = null
  try {
    currentTask = uni.connectSocket({
      url,
      protocols: [WS_SUB_PROTOCOL_MARKER, token],
      success: () => {
        console.log('[Mobile WS] 发起连接成功')
      },
      fail: (err) => {
        if (epoch !== connectionEpoch || (currentTask && socketTask && socketTask !== currentTask)) return
        console.warn('[Mobile WS] 发起连接失败:', err)
        handleConnectionDrop(epoch, uid, !hasOpenedInCurrentAttempt)
      }
    })
    socketTask = currentTask

    if (!currentTask) {
      handleConnectionDrop(epoch, uid, true)
      return
    }
    const boundTask = currentTask

    boundTask.onOpen(() => {
      if (epoch !== connectionEpoch || socketTask !== boundTask) return
      hasOpenedInCurrentAttempt = true
      awaitingPong = false
      connectionState = 'OPEN'
      reconnectAttempts = 0
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      startHeartbeat(epoch, boundTask, uid)
      console.log(`[Mobile WS] 学生长连接建立就绪 (student_${uid})`)
    })

    boundTask.onMessage((res) => {
      if (epoch !== connectionEpoch || socketTask !== boundTask) return
      const raw = typeof res.data === 'string' ? res.data.trim() : res.data
      if (!raw) return
      awaitingPong = false
      if (raw === '连接成功' || raw === WS_HEARTBEAT_PONG) return

      console.log('[Mobile WS] 收到推送:', res.data)

      try {
        const data = JSON.parse(res.data)
        handleNotification(data)
      } catch {
        uni.showToast({
          title: String(res.data),
          icon: 'none',
          duration: 3000
        })
      }
    })

    boundTask.onClose(() => {
      if (epoch !== connectionEpoch || socketTask !== boundTask) return
      handleConnectionDrop(epoch, uid, !hasOpenedInCurrentAttempt)
    })

    boundTask.onError((err) => {
      if (epoch !== connectionEpoch || socketTask !== boundTask) return
      console.warn('[Mobile WS] 发生错误:', err)
      handleConnectionDrop(epoch, uid, !hasOpenedInCurrentAttempt, true)
    })
  } catch (e) {
    console.warn('[Mobile WS] 异常:', e)
    handleConnectionDrop(epoch, uid, true)
  }
}

/**
 * 统一幂等断连收口：同一代际内 onError / onClose / fail / 心跳假死只处理一次，避免重复调度或漏调度重连
 */
function handleConnectionDrop(
  epoch: number,
  studentId: number | string,
  closedBeforeOpen: boolean,
  closeOldTask = false
) {
  if (epoch !== connectionEpoch || connectionState === 'IDLE') return
  connectionState = 'IDLE'
  stopHeartbeat()
  awaitingPong = false
  const oldTask = socketTask
  socketTask = null
  if (closeOldTask && oldTask) {
    try {
      oldTask.close({})
    } catch {
      // ignore
    }
  }
  if (isManualClose) {
    console.log('[Mobile WS] 已手动关闭连接')
    return
  }
  console.log('[Mobile WS] 连接断开')
  scheduleReconnect(studentId, closedBeforeOpen, epoch)
}

/**
 * 处理后端不同业务类型的实时消息
 */
function handleNotification(data: any) {
  const userStore = useUserStore()

  // 1. 积分人工调账变动
  if (data.type === 'points_adjusted') {
    if (typeof data.change === 'number') {
      userStore.updatePoints(data.change)
    }
    if (typeof data.currentPoints === 'number') {
      userStore.setUserInfo({ currentPoints: data.currentPoints })
    }
    uni.showModal({
      title: data.title || '系统积分变动',
      content: `${data.reason ? '原因：' + data.reason + '\r\n' : ''}积分变动：${data.change > 0 ? '+' : ''}${data.change} 分\r\n当前可用余额：${data.currentPoints || userStore.userInfo.currentPoints} 分`,
      showCancel: false,
      confirmText: '我知道了'
    })
    return
  }

  // 2. 活动打卡签到奖励入账
  if (data.type === 'activity_checkin_reward') {
    if (typeof data.pointsAwarded === 'number') {
      userStore.updatePoints(data.pointsAwarded)
    }
    if (typeof data.currentPoints === 'number') {
      userStore.setUserInfo({ currentPoints: data.currentPoints })
    }
    uni.showModal({
      title: '🎉 打卡奖励已到账',
      content: `参与【${data.activityTitle || '校园活动'}】成功打卡！\r\n奖励到账：+${data.pointsAwarded} 分\r\n当前可用余额：${data.currentPoints || userStore.userInfo.currentPoints} 分`,
      showCancel: false,
      confirmText: '查看详情'
    })
    return
  }

  // 3. 礼品订单核销/确认送达
  if (data.type === 'gift_send') {
    uni.showModal({
      title: '🎁 礼品核销成功',
      content: data.content || '您的礼品订单已由管理员确认送达并完成核销！',
      showCancel: false,
      confirmText: '太棒了'
    })
    return
  }

  // 4. 其他默认通知
  uni.showToast({
    title: data.title || data.content || data.msg || '收到新通知',
    icon: 'none',
    duration: 3500
  })
}

/**
 * 断线自动重连（上限 5 次；握手前异常关闭先通过 /student/info 探活拦截 401 无效重试）
 */
function scheduleReconnect(
  studentId: number | string,
  closedBeforeOpen: boolean,
  epoch: number
) {
  if (epoch !== connectionEpoch || isManualClose) return
  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    console.warn(`[Mobile WS] 已达到最大重连次数(${MAX_RECONNECT_ATTEMPTS})，停止自动重连`)
    return
  }
  if (reconnectTimer) return
  reconnectAttempts++
  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null
    if (epoch !== connectionEpoch || isManualClose) return
    const userStore = useUserStore()
    const token = uni.getStorageSync('student_token')
    if (!userStore.isLoggedIn || !token) return

    if (closedBeforeOpen) {
      try {
        // mobile-app request.ts 默认 showToast=false，非 401 网络/5xx 错误保持静默；
        // 若返回 401，handleUnauthorized 会同步调用 userStore.logout() 清理凭证与 WS
        await getStudentProfileApi()
      } catch (err: unknown) {
        if (epoch !== connectionEpoch || isManualClose) return
        const apiErr = err as ApiError
        const isAuthError = apiErr?.code === 401 || apiErr?.httpStatus === 401
        if (isAuthError) {
          console.warn('[Mobile WS] 鉴权已失效(401)，停止自动重连')
          if (userStore.isLoggedIn || uni.getStorageSync('student_token')) {
            userStore.logout()
          } else {
            closeStudentWebSocket()
          }
          return
        }
        if (!uni.getStorageSync('student_token') || !userStore.isLoggedIn) {
          return
        }
      }
      if (epoch !== connectionEpoch || !uni.getStorageSync('student_token') || !userStore.isLoggedIn || isManualClose) {
        return
      }
    }

    initStudentWebSocket(studentId)
  }, 6000)
}

/**
 * 主动断开连接 (例如学生退出登录时)
 */
export function closeStudentWebSocket() {
  connectionEpoch++
  isManualClose = true
  connectionState = 'IDLE'
  hasOpenedInCurrentAttempt = false
  awaitingPong = false
  reconnectAttempts = 0
  stopHeartbeat()
  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
  const oldTask = socketTask
  socketTask = null
  if (oldTask) {
    try {
      oldTask.close({})
    } catch {
      // ignore
    }
  }
}
