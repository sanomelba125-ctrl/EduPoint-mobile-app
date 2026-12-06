<template>
  <view class="cert-page-wrap">
    <!-- 顶部状态栏与自定义导航 -->
    <view class="cert-nav-header">
      <view class="cert-back-btn" @click="handleBack">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
          <path d="M20,11V13H8L13.5,18.5L12.08,19.92L4.16,12L12.08,4.08L13.5,5.5L8,11H20Z" />
        </svg>
      </view>
      <text class="nav-title">电子证书</text>
      <view class="nav-placeholder" @click="goToVerifyCenter">
        <text class="verify-link">验真</text>
      </view>
    </view>

    <!-- 证书切换横滑栏 -->
    <scroll-view v-if="certList.length" scroll-x class="cert-scroll-tabs" :show-scrollbar="false">
      <view class="tabs-inner">
        <view
          v-for="(item, index) in certList"
          :key="item.id"
          class="cert-tab-pill"
          :class="{ active: currentIndex === index }"
          @click="selectCert(index)"
        >
          <text class="pill-text">{{ item.title || item.activityTitle }}</text>
        </view>
      </view>
    </scroll-view>

    <!-- 无任何证书时的空状态 -->
    <view v-if="!certList.length && !loadingCerts" class="cert-empty-wrap">
      <app-empty icon="certificate" title="暂无已签发的电子证书" desc="完成活动出勤打卡并结项后，证书会自动签发到这里" />
    </view>

    <!-- 证书主体画幅 (严格参考原型) -->
    <view class="cert-stage" v-if="currentCert">
      <view class="cert-card-board" id="certBoard">
        <!-- 底纹水印 -->
        <view class="cert-watermark-txt">CAMPUS CREDENTIAL</view>

        <view class="cert-sub-header">UNIVERSITY ACTIVITY CREDENTIAL</view>
        <view class="cert-main-title">荣誉结项证书</view>

        <!-- 证书正文 -->
        <view class="cert-body-content">
          <text>兹证明 </text>
          <text class="cert-student-name">{{ studentName }}</text>
          <text> 同学（学号：</text>
          <text class="cert-student-no">{{ studentNo }}</text>
          <text>）在参加由 </text>
          <text class="cert-issuer-text">{{ currentCert.issuer }}</text>
          <text> 组织的 </text>
          <text class="cert-act-name">【{{ currentCert.activityTitle }}】</text>
          <text> 中，按时出勤签到，表现优异，经考核准予结业，特发此证！</text>
        </view>

        <!-- 撤销 / 过期标记 -->
        <view v-if="currentCert.status !== 1" class="cert-revoked-tag" :class="{ expired: currentCert.status === 3 }">
          <text v-if="currentCert.status === 2">【已作废撤销】{{ currentCert.revokeReason }}</text>
          <text v-else>【已过有效期】该证书超出有效保护期限，仅存档不再具备核验效力</text>
        </view>

        <!-- 底部防伪二维码与签章 -->
        <view class="cert-bottom-meta">
          <view class="cert-qr-box">
            <!-- 矢量防伪二维码 -->
            <view class="qr-canvas">
              <svg viewBox="0 0 24 24" width="44" height="44" fill="#1e293b">
                <path d="M4,4H10V10H4V4M20,4V10H14V4H20M14,15H16V13H14V11H16V13H18V11H20V13H18V15H20V18H18V20H16V18H13V20H11V16H14V15M16,15V18H18V15H16M4,20V14H10V20H4M6,6V8H8V6H6M16,6V8H18V6H16M6,16V18H8V16H6M4,11H6V13H4V11M9,11H13V15H11V13H9V11M11,6H13V10H11V6M2,2V12H12V2H2M2,22H12V12H2V22M22,2H12V12H22V2M22,22V16H18V20H16V22H22Z"/>
              </svg>
            </view>
            <text class="cert-no-label">NO: {{ currentCert.certificateNo }}</text>
          </view>

          <view class="cert-signer-box">
            <text class="issuer-name">{{ currentCert.issuer }}</text>
            <text class="issue-date">{{ currentCert.issueTime }}</text>
          </view>
        </view>

        <!-- 矢量权威防伪电子印章（svg 内的文字在 uni-app 下不渲染，改用 HTML 叠字） -->
        <view class="cert-seal-wrap">
          <svg class="cert-official-seal-svg" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="46" fill="none" stroke="#dc2626" stroke-width="2.5" />
            <circle cx="50" cy="50" r="42" fill="none" stroke="#dc2626" stroke-width="1" />
            <polygon points="50,26 53,35 62,35 55,40 57,49 50,44 43,49 45,40 38,35 47,35" fill="#dc2626" />
          </svg>
          <text class="seal-issuer-txt">{{ sealIssuerText }}</text>
          <text class="seal-verify-txt">★ 防伪验讫 ★</text>
        </view>
      </view>
    </view>

    <!-- 底部操作栏 -->
    <view v-if="currentCert" class="cert-action-bar">
      <button class="btn btn-outline" @click="handleOnlineVerify">
        在线核验证书
      </button>
      <button class="btn btn-primary" :disabled="savingCert" @click="handleSaveToAlbum">
        {{ savingCert ? '正在导出...' : '保存高清证书' }}
      </button>
    </view>

    <!-- 在线核验弹窗 (浮层) -->
    <view v-if="verifyModalVisible" class="verify-popup-mask" @click="verifyModalVisible = false">
      <view class="verify-popup-card" @click.stop>
        <view class="popup-header">
          <text class="popup-title">电子证书官方防伪核验</text>
          <view class="popup-close" @click="verifyModalVisible = false">×</view>
        </view>
        <view class="popup-body">
          <view class="verify-status-tag" :class="verifyStateClass">
            <text class="status-icon">{{ verifyStateIcon }}</text>
            <text class="status-txt">{{ verifyStateText }}</text>
          </view>
          <view class="verify-info-list">
            <view class="info-row">
              <text class="k">防伪编号：</text>
              <text class="v mono">{{ currentCert?.certificateNo }}</text>
            </view>
            <view class="info-row">
              <text class="k">获奖学生：</text>
              <text class="v">{{ maskedStudentName }} (脱敏隐私保护)</text>
            </view>
            <view class="info-row">
              <text class="k">证书名称：</text>
              <text class="v">{{ currentCert?.title }}</text>
            </view>
            <view class="info-row">
              <text class="k">所属活动：</text>
              <text class="v">{{ currentCert?.activityTitle }}</text>
            </view>
            <view class="info-row">
              <text class="k">签发机构：</text>
              <text class="v">{{ currentCert?.issuer }}</text>
            </view>
            <view class="info-row">
              <text class="k">颁发时间：</text>
              <text class="v">{{ currentCert?.issueTime }}</text>
            </view>
            <view v-if="currentCert?.revokeReason" class="info-row text-danger">
              <text class="k">作废原因：</text>
              <text class="v">{{ currentCert?.revokeReason }}</text>
            </view>
          </view>
        </view>
        <view class="popup-footer">
          <button class="btn btn-primary-full" @click="verifyModalVisible = false">关闭查验</button>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { useUserStore } from '@/stores/user'
import { getMyCertificatesApi, type MyCertificateItem } from '@/api/certificate'

const userStore = useUserStore()

const certList = ref<MyCertificateItem[]>([])
const currentIndex = ref(0)
const verifyModalVisible = ref(false)
const targetActivityId = ref<number | null>(null)
const targetCertNo = ref<string>('')
const loadingCerts = ref(true)
const savingCert = ref(false)

const currentCert = computed(() => {
  if (certList.value.length === 0) return null
  return certList.value[currentIndex.value] || certList.value[0]
})

const studentName = computed(() => {
  const name = userStore.userInfo?.name
  return name && name !== '未登录' ? name : '同学'
})
const studentNo = computed(() => userStore.userInfo?.studentNo || '--')

// 脱敏学生姓名
const maskedStudentName = computed(() => {
  const name = studentName.value
  if (name.length <= 1) return name
  if (name.length === 2) return `${name[0]}*`
  return `${name[0]}*${name[name.length - 1]}`
})

// 核验弹窗三态：1 有效 / 2 撤销 / 3 过期
const verifyStateClass = computed(() => {
  const s = currentCert.value?.status
  if (s === 2) return 'revoked'
  if (s === 3) return 'expired'
  return ''
})
const verifyStateIcon = computed(() => (currentCert.value?.status === 1 ? '✓' : '✕'))
const verifyStateText = computed(() => {
  const s = currentCert.value?.status
  if (s === 1) return '官方备案认证有效'
  if (s === 2) return '该凭证已被撤销作废'
  if (s === 3) return '该证书已过有效期，仅作存档'
  return '证书状态未知'
})

// 印章内圈文字跟随真实签发机构，避免与证书正文的机构矛盾
const sealIssuerText = computed(() => {
  const issuer = currentCert.value?.issuer || ''
  return issuer ? issuer.slice(0, 6) : '防伪验讫'
})

// 加载学生证书
const loadCertificates = async () => {
  loadingCerts.value = true
  try {
    const list = await getMyCertificatesApi()
    certList.value = list
    // 若路由传入了目标活动ID或证书号，自动高亮并切换到对应证书
    if (targetActivityId.value || targetCertNo.value) {
      const idx = list.findIndex(item => {
        if (targetActivityId.value && item.activityId === targetActivityId.value) return true
        if (targetCertNo.value && item.certificateNo === targetCertNo.value) return true
        return false
      })
      if (idx !== -1) {
        currentIndex.value = idx
      }
    }
  } catch (err: any) {
    uni.showToast({ title: '加载证书失败', icon: 'none' })
  } finally {
    loadingCerts.value = false
  }
}

// 切换选中的证书
const selectCert = (index: number) => {
  currentIndex.value = index
}

// 返回
const handleBack = () => {
  uni.navigateBack({
    fail: () => {
      uni.switchTab({ url: '/pages/my/index' })
    }
  })
}

// 打开独立公开核验页
const goToVerifyCenter = () => {
  const no = currentCert.value?.certificateNo || ''
  uni.navigateTo({
    url: `/pages/certificate/verify?no=${encodeURIComponent(no)}`
  })
}

// 在线核验证书
const handleOnlineVerify = () => {
  verifyModalVisible.value = true
}

// 保存证书至相册：真实把证书版面绘制成 PNG 后导出，不再空转假报成功
const handleSaveToAlbum = () => {
  if (!currentCert.value || savingCert.value) return
  savingCert.value = true
  uni.showLoading({ title: '正在导出高清证书...' })
  // #ifdef H5
  try {
    const dataUrl = renderCertToPng(currentCert.value)
    const a = document.createElement('a')
    a.href = dataUrl
    a.download = `${currentCert.value.certificateNo || 'certificate'}.png`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    uni.hideLoading()
    uni.showModal({
      title: '证书已导出',
      content: '高清 PNG 已开始下载，可用于评奖评优、综测评定及第二课堂学分核验。',
      showCancel: false
    })
  } catch (err: any) {
    uni.hideLoading()
    uni.showToast({ title: '导出失败，请重试', icon: 'none' })
  } finally {
    savingCert.value = false
  }
  // #endif
  // #ifndef H5
  uni.hideLoading()
  savingCert.value = false
  uni.showToast({ title: '图片导出暂仅支持浏览器端', icon: 'none' })
  // #endif
}

// 将证书版面按 DOM 版式绘制为 PNG（750x1000 逻辑尺寸，2 倍超采样）
const renderCertToPng = (cert: MyCertificateItem): string => {
  const W = 750
  const H = 1000
  const S = 2
  const canvas = document.createElement('canvas')
  canvas.width = W * S
  canvas.height = H * S
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas unsupported')
  ctx.scale(S, S)

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = '#8A5A18'
  ctx.lineWidth = 3
  ctx.strokeRect(24, 24, W - 48, H - 48)
  ctx.strokeStyle = '#C9A15C'
  ctx.lineWidth = 1
  ctx.strokeRect(34, 34, W - 68, H - 68)

  ctx.save()
  ctx.translate(W / 2, H / 2)
  ctx.rotate(-Math.PI / 7)
  ctx.fillStyle = 'rgba(138, 90, 24, 0.05)'
  ctx.font = 'bold 52px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('CAMPUS CREDENTIAL', 0, 0)
  ctx.restore()

  ctx.textAlign = 'center'
  ctx.fillStyle = '#64748b'
  ctx.font = '16px sans-serif'
  ctx.fillText('UNIVERSITY ACTIVITY CREDENTIAL', W / 2, 110)
  ctx.fillStyle = '#0f172a'
  ctx.font = 'bold 44px sans-serif'
  ctx.fillText('荣誉结项证书', W / 2, 175)

  const body =
    `兹证明 ${studentName.value} 同学（学号：${studentNo.value}）在参加由 ${cert.issuer} 组织的` +
    `【${cert.activityTitle}】中，按时出勤签到，表现优异，经考核准予结业，特发此证！`
  ctx.fillStyle = '#334155'
  ctx.font = '22px sans-serif'
  ctx.textAlign = 'left'
  const maxW = W - 160
  let line = ''
  let y = 260
  for (const ch of body) {
    if (ctx.measureText(line + ch).width > maxW) {
      ctx.fillText(line, 80, y)
      line = ch
      y += 38
    } else {
      line += ch
    }
  }
  if (line) ctx.fillText(line, 80, y)

  if (cert.status !== 1) {
    const expired = cert.status === 3
    ctx.strokeStyle = expired ? '#d97706' : '#dc2626'
    ctx.fillStyle = expired ? 'rgba(217, 119, 6, 0.9)' : 'rgba(220, 38, 38, 0.9)'
    ctx.lineWidth = 3
    ctx.save()
    ctx.translate(W / 2, 560)
    ctx.rotate(-Math.PI / 12)
    ctx.strokeRect(-150, -34, 300, 68)
    ctx.font = 'bold 30px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(expired ? '已过有效期' : '已作废撤销', 0, 12)
    ctx.restore()
  }

  ctx.textAlign = 'left'
  ctx.fillStyle = '#475569'
  ctx.font = '16px sans-serif'
  ctx.fillText(`NO: ${cert.certificateNo}`, 80, H - 120)
  ctx.textAlign = 'right'
  ctx.fillStyle = '#0f172a'
  ctx.font = 'bold 20px sans-serif'
  ctx.fillText(cert.issuer, W - 80, H - 140)
  ctx.fillStyle = '#64748b'
  ctx.font = '16px sans-serif'
  ctx.fillText(cert.issueTime, W - 80, H - 112)

  ctx.strokeStyle = '#dc2626'
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.arc(W - 160, H - 260, 62, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(W - 160, H - 260, 55, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = '#dc2626'
  ctx.textAlign = 'center'
  ctx.font = 'bold 13px sans-serif'
  ctx.fillText(sealIssuerText.value, W - 160, H - 240)
  ctx.font = '11px sans-serif'
  ctx.fillText('★ 防伪验讫 ★', W - 160, H - 222)

  return canvas.toDataURL('image/png')
}

onLoad((query: any) => {
  if (query?.activityId) {
    targetActivityId.value = Number(query.activityId)
  }
  if (query?.no || query?.certificateNo) {
    targetCertNo.value = decodeURIComponent(query.no || query.certificateNo)
  }
})

onMounted(() => {
  loadCertificates()
})
</script>

<style scoped>
.cert-page-wrap {
  min-height: 100vh;
  background-color: #0F1411;
  padding-bottom: calc(40px + env(safe-area-inset-bottom, 0px));
  box-sizing: border-box;
}

/* 顶部导航 */
.cert-nav-header {
  padding: calc(var(--status-bar-height, 0px) + 12px) 16px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background-color: rgba(15, 20, 17, 0.96);
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
  position: sticky;
  top: 0;
  z-index: 20;
}

.cert-back-btn {
  color: #F6F3EC;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.08);
}

.cert-back-btn:active {
  background: rgba(255, 255, 255, 0.16);
}

.nav-title {
  font-size: 16px;
  font-weight: 600;
  color: #F6F3EC;
  letter-spacing: 0.5px;
}

.nav-placeholder {
  width: 44px;
  text-align: right;
}

.verify-link {
  font-size: 13px;
  color: #8FC7AF;
  font-weight: 500;
}

/* 证书切换 */
.cert-scroll-tabs {
  white-space: nowrap;
  padding: 14px 16px 4px;
  box-sizing: border-box;
}

.tabs-inner {
  display: flex;
  gap: 10px;
}

.cert-tab-pill {
  background-color: rgba(255, 255, 255, 0.06);
  padding: 7px 16px;
  border-radius: 999px;
  transition: all 0.2s;
  flex-shrink: 0;
}

.cert-tab-pill.active {
  background-color: #0E6A4E;
}

.pill-text {
  font-size: 12px;
  color: rgba(246, 243, 236, 0.6);
}

.cert-tab-pill.active .pill-text {
  color: #F6F3EC;
  font-weight: 600;
}

/* 证书画幅（保持纸质证书质感） */
.cert-stage {
  padding: 14px 16px;
}

.cert-card-board {
  background: #FFFDF8;
  border: 6px double #9A6B21;
  border-radius: 10px;
  padding: 26px 18px 22px;
  position: relative;
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.4);
  overflow: hidden;
  text-align: center;
  color: #1D2129;
}

.cert-watermark-txt {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%) rotate(-25deg);
  font-size: 34px;
  font-weight: 900;
  color: rgba(154, 107, 33, 0.055);
  pointer-events: none;
  white-space: nowrap;
  letter-spacing: 4px;
}

.cert-sub-header {
  font-size: 9px;
  letter-spacing: 2.5px;
  color: #8A6A38;
  text-transform: uppercase;
  margin-bottom: 5px;
}

.cert-main-title {
  font-size: 23px;
  font-weight: 700;
  color: #8A5A18;
  letter-spacing: 7px;
  margin-bottom: 20px;
}

.cert-body-content {
  font-size: 13px;
  color: #3D4249;
  line-height: 2;
  text-align: justify;
  padding: 0 6px;
  margin-bottom: 24px;
}

.cert-student-name {
  font-size: 15px;
  font-weight: 700;
  color: #1D2129;
  border-bottom: 1.5px solid #9A6B21;
  padding: 0 4px;
}

.cert-student-no {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
}

.cert-act-name {
  font-weight: 700;
  color: #1D2129;
}

.cert-revoked-tag {
  background: #FAEDEB;
  color: #B23B33;
  padding: 8px;
  border-radius: 4px;
  font-size: 11px;
  margin-bottom: 14px;
}

.cert-revoked-tag.expired {
  background: #F8F1E3;
  color: #A06A17;
}

.cert-bottom-meta {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  padding: 0 4px;
  margin-top: 20px;
}

.cert-qr-box {
  text-align: left;
}

.qr-canvas {
  width: 50px;
  height: 50px;
  background: #FFFFFF;
  border: 1px solid #DDD8CC;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.cert-no-label {
  display: block;
  font-size: 9px;
  color: #8A9099;
  margin-top: 5px;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  white-space: nowrap;
}

.cert-signer-box {
  text-align: right;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}

.cert-signer-box .issuer-name {
  font-weight: 700;
  color: #1D2129;
  font-size: 13px;
}

.cert-signer-box .issue-date {
  font-size: 11px;
  color: #8A9099;
  margin-top: 2px;
}

.cert-seal-wrap {
  position: absolute;
  right: 12px;
  bottom: 16px;
  width: 80px;
  height: 80px;
  transform: rotate(-12deg);
  opacity: 0.9;
  pointer-events: none;
}

.cert-official-seal-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.seal-issuer-txt {
  position: absolute;
  top: 50px;
  left: 0;
  right: 0;
  text-align: center;
  font-size: 9px;
  font-weight: 700;
  color: #C0392B;
  letter-spacing: 1px;
}

.seal-verify-txt {
  position: absolute;
  top: 60px;
  left: 0;
  right: 0;
  text-align: center;
  font-size: 8px;
  color: #C0392B;
}

/* 操作按钮 */
.cert-action-bar {
  padding: 16px 16px calc(16px + env(safe-area-inset-bottom, 0px));
  display: flex;
  gap: 12px;
}

.btn {
  flex: 1;
  height: 44px;
  border-radius: 12px;
  font-size: 14px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  margin: 0;
}

.btn::after {
  border: none;
}

.btn-outline {
  border: 1px solid rgba(246, 243, 236, 0.22);
  color: #F6F3EC;
  background: rgba(255, 255, 255, 0.06);
}

.btn-primary {
  background-color: #0E6A4E;
  color: #FFFFFF;
}

.btn-primary:active {
  background-color: #0B563F;
}

/* 核验浮层 */
.verify-popup-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.6);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
  padding: 20px;
}

.verify-popup-card {
  width: 100%;
  max-width: 360px;
  background: #FFFFFF;
  border-radius: 20px;
  overflow: hidden;
  max-height: 84vh;
  display: flex;
  flex-direction: column;
}

.popup-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 18px 18px 10px;
}

.popup-title {
  font-size: 16px;
  font-weight: 700;
  color: #1D2129;
}

.popup-close {
  font-size: 22px;
  color: #B4B9C0;
  line-height: 1;
  padding: 0 4px;
}

.popup-body {
  padding: 6px 18px 16px;
  overflow-y: auto;
}

.verify-status-tag {
  background-color: #F3F8F5;
  border-radius: 10px;
  padding: 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
}

.verify-status-tag.revoked {
  background-color: #FAEDEB;
}

.verify-status-tag.expired {
  background-color: #F8F1E3;
}

.status-icon {
  font-weight: 800;
  font-size: 16px;
  color: #0E6A4E;
}

.verify-status-tag.revoked .status-icon { color: #B23B33; }
.verify-status-tag.expired .status-icon { color: #A06A17; }

.status-txt {
  font-size: 13px;
  font-weight: 600;
  color: #0E6A4E;
}

.verify-status-tag.revoked .status-txt { color: #B23B33; }
.verify-status-tag.expired .status-txt { color: #A06A17; }

.verify-info-list {
  font-size: 12px;
  line-height: 1.8;
}

.info-row {
  display: flex;
  padding: 7px 0;
  border-bottom: 1px solid #F5F2EB;
}

.info-row:last-child {
  border-bottom: none;
}

.info-row .k {
  width: 72px;
  color: #8A9099;
  flex-shrink: 0;
}

.info-row .v {
  flex: 1;
  color: #1D2129;
}

.info-row .v.mono {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  color: #0E6A4E;
  font-weight: 600;
}

.text-danger {
  color: #B23B33;
}

.popup-footer {
  padding: 12px 18px 18px;
}

.btn-primary-full {
  width: 100%;
  height: 42px;
  background-color: #0E6A4E;
  color: #FFFFFF;
  border-radius: 12px;
  font-size: 14px;
  font-weight: 600;
  border: none;
  margin: 0;
}

.btn-primary-full::after {
  border: none;
}

.cert-empty-wrap {
  padding: 60px 24px;
}
</style>
