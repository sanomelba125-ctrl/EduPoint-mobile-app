<template>
  <view class="verify-page-wrap">
    <!-- 顶部导航 -->
    <view class="verify-header">
      <view class="back-btn" @click="handleBack">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
          <path d="M20,11V13H8L13.5,18.5L12.08,19.92L4.16,12L12.08,4.08L13.5,5.5L8,11H20Z" />
        </svg>
      </view>
      <text class="header-title">官方防伪查验平台</text>
      <view style="width: 32px;"></view>
    </view>

    <!-- 检索框卡片 -->
    <view class="search-card">
      <view class="search-intro">
        <text class="intro-title">电子荣誉证书真伪核验</text>
        <text class="intro-desc">请输入电子凭证唯一防伪 UUID 编号进行公开溯源核验</text>
      </view>

      <view class="input-row">
        <input
          v-model="inputCode"
          class="cert-input"
          placeholder="例: CERT-2026-ACT2-A89F3B12"
          placeholder-class="input-placeholder"
          @confirm="handleVerify"
        />
        <button class="verify-btn" :loading="loading" @click="handleVerify">查验</button>
      </view>

      <view class="quick-tags">
        <text class="quick-title">编号可在「我的证书」页或证书纸质存档上找到</text>
      </view>
    </view>

    <!-- 核验结果展示 -->
    <view v-if="result" class="result-wrap">
      <view class="result-card" :class="{ revoked: result.status === 2, expired: result.status === 3 }">
        <!-- 头部状态标识 -->
        <view class="status-banner">
          <view class="status-badge-icon">
            <svg v-if="result.status === 1" viewBox="0 0 24 24" width="28" height="28" fill="#0E6A4E">
              <path d="M12 1L3 5V11C3 16.55 6.84 21.74 12 23C17.16 21.74 21 16.55 21 11V5L12 1M10 16.5L6 12.5L7.41 11.09L10 13.67L16.59 7.08L18 8.5L10 16.5Z"/>
            </svg>
            <svg v-else-if="result.status === 3" viewBox="0 0 24 24" width="28" height="28" fill="#A06A17">
              <path d="M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2M12,4A8,8 0 0,1 20,12A8,8 0 0,1 12,20A8,8 0 0,1 4,12A8,8 0 0,1 12,4M12.5,7V12.25L17,14.92L16.25,16.15L11,13V7H12.5Z"/>
            </svg>
            <svg v-else viewBox="0 0 24 24" width="28" height="28" fill="#B23B33">
              <path d="M12,2C17.53,2 22,6.47 22,12C22,17.53 17.53,22 12,22C6.47,22 2,17.53 2,12C2,6.47 6.47,2 12,2M15.59,7L12,10.59L8.41,7L7,8.41L10.59,12L7,15.59L8.41,17L12,13.41L15.59,17L17,15.59L13.41,12L17,8.41L15.59,7Z"/>
            </svg>
          </view>
          <view class="status-texts">
            <text class="status-main">{{ result.statusText }}</text>
            <text class="status-sub">
              {{ result.status === 1 ? '官方数字签名校验通过，该凭证真实受保' : (result.status === 3 ? '该荣誉凭证已超过有效保护期限' : '校方已撤销作废该荣誉凭证') }}
            </text>
          </view>
        </view>

        <!-- 详细信息清单（隐私保护脱敏） -->
        <view class="info-list">
          <view class="info-item">
            <text class="item-label">防伪编号：</text>
            <text class="item-value mono">{{ result.certificateNo }}</text>
          </view>

          <view class="info-item">
            <text class="item-label">获奖学生：</text>
            <view class="item-value">
              <text class="name-text">{{ result.studentNameMasked }}</text>
              <text class="privacy-badge">隐私脱敏保护</text>
            </view>
          </view>

          <view class="info-item">
            <text class="item-label">证书名称：</text>
            <text class="item-value font-bold">{{ result.title }}</text>
          </view>

          <view class="info-item">
            <text class="item-label">归属活动：</text>
            <text class="item-value">{{ result.activityTitle }}</text>
          </view>

          <view class="info-item">
            <text class="item-label">签发机构：</text>
            <text class="item-value">{{ result.issuer }}</text>
          </view>

          <view class="info-item">
            <text class="item-label">颁发日期：</text>
            <text class="item-value">{{ result.issueTime }}</text>
          </view>

          <view v-if="result.revokeReason" class="info-item revoke-box">
            <text class="item-label text-danger">撤销原因：</text>
            <text class="item-value text-danger font-bold">{{ result.revokeReason }}</text>
          </view>

          <view class="info-item time-item">
            <text class="item-label">查验时间：</text>
            <text class="item-value">{{ result.verifyTime }}</text>
          </view>
        </view>

        <!-- 底部公信力说明 -->
        <view class="card-footer">
          <text class="footer-note">EduPoint 校园活动积分与第二课堂防伪溯源体系认证</text>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { verifyCertificateApi, type VerifyCertificateResult } from '@/api/certificate'

const inputCode = ref('')
const loading = ref(false)
const result = ref<VerifyCertificateResult | null>(null)

onLoad((options: any) => {
  if (options && (options.no || options.certificateNo)) {
    inputCode.value = decodeURIComponent(options.no || options.certificateNo)
  }
})

onMounted(() => {
  if (inputCode.value) {
    handleVerify()
  }
})

const handleVerify = async () => {
  const code = inputCode.value.trim()
  if (!code) {
    uni.showToast({ title: '请输入证书防伪编号', icon: 'none' })
    return
  }

  loading.value = true
  try {
    const res = await verifyCertificateApi(code)
    result.value = res
  } catch (err: any) {
    uni.showToast({ title: err.message || '核验未通过，请核查编号', icon: 'none' })
    result.value = null
  } finally {
    loading.value = false
  }
}

const handleBack = () => {
  uni.navigateBack({
    fail: () => {
      uni.switchTab({ url: '/pages/my/index' })
    }
  })
}
</script>

<style scoped>
.verify-page-wrap {
  min-height: 100vh;
  background: #F5F3EE;
  padding-bottom: 40px;
}

.verify-header {
  padding: calc(var(--status-bar-height, 0px) + 12px) 16px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: #F5F3EE;
}

.back-btn {
  color: #4A5058;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #FFFFFF;
  border: 1px solid #ECE9E2;
}

.back-btn:active {
  background: #F1EFE9;
}

.header-title {
  font-size: 16px;
  font-weight: 600;
  color: #1D2129;
}

.search-card {
  margin: 8px 16px 16px;
  background: #FFFFFF;
  border-radius: 18px;
  border: 1px solid #ECE9E2;
  padding: 20px 18px;
}

.search-intro {
  margin-bottom: 16px;
}

.intro-title {
  font-size: 18px;
  font-weight: 700;
  color: #1D2129;
  display: block;
  letter-spacing: 0.3px;
}

.intro-desc {
  font-size: 12px;
  color: #8A9099;
  margin-top: 6px;
  display: block;
  line-height: 1.5;
}

.input-row {
  display: flex;
  gap: 10px;
  margin-bottom: 12px;
}

.cert-input {
  flex: 1;
  height: 44px;
  background: #FAF9F6;
  border: 1px solid #E6E2DA;
  border-radius: 12px;
  padding: 0 14px;
  font-size: 13px;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  color: #1D2129;
}

.input-placeholder {
  color: #B4B9C0;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

.verify-btn {
  min-width: 84px;
  padding: 0 18px;
  height: 44px;
  background: #0E6A4E;
  color: #FFFFFF;
  border-radius: 12px;
  font-size: 14px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  white-space: nowrap;
  border: none;
  margin: 0;
}

.verify-btn::after {
  border: none;
}

.quick-tags {
  display: flex;
  align-items: center;
  gap: 8px;
}

.quick-title {
  font-size: 11px;
  color: #A2A8B0;
  line-height: 1.5;
}

.result-wrap {
  padding: 0 16px;
}

.result-card {
  background: #FFFFFF;
  border-radius: 18px;
  border: 1px solid #ECE9E2;
  overflow: hidden;
}

.status-banner {
  background: #F3F8F5;
  padding: 18px 16px;
  display: flex;
  align-items: center;
  gap: 12px;
  border-bottom: 1px solid #E7F0EB;
}

.result-card.revoked .status-banner {
  background: #FAEDEB;
  border-bottom-color: #F3DDD9;
}

.result-card.expired .status-banner {
  background: #F8F1E3;
  border-bottom-color: #F0E5CD;
}

.status-badge-icon {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: #FFFFFF;
  display: flex;
  align-items: center;
  justify-content: center;
}

.status-texts {
  display: flex;
  flex-direction: column;
}

.status-main {
  font-size: 16px;
  font-weight: 700;
  color: #0E6A4E;
}

.result-card.revoked .status-main {
  color: #B23B33;
}

.result-card.expired .status-main {
  color: #A06A17;
}

.status-sub {
  font-size: 11px;
  color: #8A9099;
  margin-top: 3px;
  line-height: 1.5;
}

.info-list {
  padding: 8px 16px 12px;
}

.info-item {
  display: flex;
  padding: 10px 0;
  border-bottom: 1px solid #F5F2EB;
  font-size: 13px;
  line-height: 1.6;
}

.info-item:last-child {
  border-bottom: none;
}

.item-label {
  width: 76px;
  color: #8A9099;
  flex-shrink: 0;
}

.item-value {
  flex: 1;
  color: #1D2129;
  display: flex;
  align-items: center;
  gap: 6px;
}

.item-value.mono {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  color: #0E6A4E;
  font-weight: 600;
}

.name-text {
  font-weight: 600;
}

.privacy-badge {
  font-size: 10px;
  color: #0E6A4E;
  background: #F3F8F5;
  padding: 1px 7px;
  border-radius: 4px;
}

.font-bold {
  font-weight: 600;
}

.revoke-box {
  background: #FAEDEB;
  padding: 10px 12px;
  border-radius: 8px;
  margin: 8px 0;
  border-bottom: none;
}

.text-danger {
  color: #B23B33;
}

.time-item {
  font-size: 11px;
}

.time-item .item-label,
.time-item .item-value {
  color: #A2A8B0;
}

.card-footer {
  background: #FAF9F6;
  padding: 12px 16px;
  text-align: center;
}

.footer-note {
  font-size: 10px;
  color: #B4B9C0;
  letter-spacing: 0.5px;
}
</style>
