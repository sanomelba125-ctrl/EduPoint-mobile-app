<script setup lang="ts">
import { ref } from 'vue'
import { useUserStore } from '@/stores'
import { studentLoginApi } from '@/api/auth'
import { initStudentWebSocket } from '@/utils/websocket'

const userStore = useUserStore()

const studentNo = ref('')
const password = ref('')
const loading = ref(false)

// 仅在非生产环境或显式配置时展示快捷体验按钮
const isDemoMode = import.meta.env.MODE !== 'production' || import.meta.env.VITE_ENABLE_DEMO_ACCOUNTS === 'true'

// 一键填入系统内置演示学生账号
const fillStudent = (no: string, pwd = '123456') => {
  studentNo.value = no
  password.value = pwd
}

const browseAsGuest = () => {
  uni.switchTab({ url: '/pages/activity/index' })
}

// 登录提交
const handleLogin = async () => {
  const no = studentNo.value.trim()
  const pwd = password.value.trim()

  if (!no) {
    uni.showToast({ title: '请输入学号', icon: 'none' })
    return
  }
  if (!pwd) {
    uni.showToast({ title: '请输入密码', icon: 'none' })
    return
  }

  loading.value = true
  try {
    const res = await studentLoginApi({
      studentNo: no,
      password: pwd
    })

    if (!res?.token) {
      uni.showToast({ title: '登录失败：服务端未返回有效令牌', icon: 'none' })
      return
    }

    userStore.setToken(res.token)
    const profile = res.userInfo || res.student || res.studentInfo
    if (profile) {
      userStore.setUserInfo(profile)
      if (profile.id) {
        initStudentWebSocket(profile.id)
      }
    }
    uni.showToast({ title: '学籍认证成功', icon: 'success' })
    setTimeout(() => {
      uni.switchTab({ url: '/pages/activity/index' })
    }, 600)
  } catch (err: any) {
    // 真实展示后端返回的业务错误信息（如密码错误、账号已被冻结等），严禁伪造登录态与假Token
    const errorMsg = err?.message || '认证失败：学号或密码错误'
    uni.showToast({
      title: errorMsg,
      icon: 'none'
    })
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <view class="login-wrapper">
    <!-- 品牌区 -->
    <view class="brand-hero-section">
      <view class="brand-logo-circle">
        <svg viewBox="0 0 24 24" class="logo-svg">
          <path d="M12 3L1 9L12 15L21 10.09V17H23V9M5 13.18V17.18L12 21L19 17.18V13.18L12 17L5 13.18Z" />
        </svg>
      </view>
      <text class="brand-title">EduPoint</text>
      <text class="brand-sub">校园第二课堂 · 活动积分服务</text>
    </view>

    <!-- 登录表单 -->
    <view class="login-form">
      <view class="field-group">
        <text class="field-label">学号</text>
        <input
          v-model="studentNo"
          class="field-input"
          type="text"
          placeholder="请输入本人学号"
          placeholder-class="input-placeholder"
        />
      </view>

      <view class="field-group">
        <text class="field-label">密码</text>
        <input
          v-model="password"
          class="field-input"
          type="password"
          placeholder="统一认证密码"
          placeholder-class="input-placeholder"
          @confirm="handleLogin"
        />
      </view>

      <button
        class="submit-login-btn"
        :loading="loading"
        :disabled="loading"
        @click="handleLogin"
      >
        {{ loading ? '校验中...' : '登录' }}
      </button>

      <!-- 游客出口：401 被 reLaunch 到本页时页面栈已清空，必须提供不登录的离开路径 -->
      <view class="guest-exit-row" @click="browseAsGuest">
        <text class="guest-exit-txt">暂不登录，先逛逛</text>
      </view>
    </view>

    <!-- 使用须知 -->
    <view class="auth-notice-card">
      <text class="notice-title">使用须知</text>
      <text class="notice-body">
        本平台依托学校教务学工系统统一授权，不支持自主注册与线上找回密码。初始密码为证件后六位；如因代刷卡违规被冻结或遗忘密码，请携带学生证前往学院学工组处理。
      </text>
    </view>

    <!-- 演示账号 -->
    <view class="quick-prefill-wrap" v-if="isDemoMode">
      <text class="prefill-title">演示账号 · 密码 123456</text>
      <view class="prefill-btns-row">
        <view class="prefill-btn" @click="fillStudent('2023010401')">
          张晓明
        </view>
        <view class="prefill-btn" @click="fillStudent('20220101')">
          张伟
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.login-wrapper {
  padding: 32rpx 56rpx 24rpx;
  display: flex;
  flex-direction: column;
  min-height: calc(100vh - var(--window-top, 0px));
  background-color: #F5F3EE;
  box-sizing: border-box;
}

/* ============ 品牌区 ============ */
.brand-hero-section {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  margin: 32rpx 0 44rpx;
}

.brand-logo-circle {
  width: 120rpx;
  height: 120rpx;
  background-color: #0E6A4E;
  border-radius: 32rpx;
  margin-bottom: 32rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

.logo-svg {
  width: 60rpx;
  height: 60rpx;
  fill: #F6F3EC;
}

.brand-title {
  font-size: 52rpx;
  font-weight: 700;
  color: #1D2129;
  line-height: 1.2;
  letter-spacing: -0.5rpx;
}

.brand-sub {
  font-size: 25rpx;
  color: #8A9099;
  margin-top: 14rpx;
  letter-spacing: 1rpx;
}

/* ============ 表单 ============ */
.login-form {
  margin-top: 8rpx;
}

.field-group {
  margin-bottom: 30rpx;
}

.field-label {
  display: block;
  font-size: 23rpx;
  font-weight: 500;
  color: #7A818B;
  margin-bottom: 12rpx;
  letter-spacing: 0.5rpx;
}

.field-input {
  width: 100%;
  height: 92rpx;
  padding: 0 26rpx;
  border: 1rpx solid #E6E2DA;
  border-radius: 18rpx;
  font-size: 29rpx;
  color: #1D2129;
  background-color: #FFFFFF;
  box-sizing: border-box;
  transition: border-color 0.2s;
}

.field-input:focus {
  border-color: #0E6A4E;
}

.input-placeholder {
  color: #B4B9C0;
  font-size: 27rpx;
}

.submit-login-btn {
  width: 100%;
  height: 92rpx;
  line-height: 92rpx;
  background-color: #0E6A4E;
  color: #FFFFFF;
  border: none;
  border-radius: 18rpx;
  font-size: 30rpx;
  font-weight: 600;
  letter-spacing: 4rpx;
  margin-top: 12rpx;
}

.submit-login-btn::after {
  border: none;
}

.submit-login-btn:active {
  background-color: #0B563F;
}

.submit-login-btn[disabled] {
  background-color: #7FA899;
  color: #F2F6F4;
}

.guest-exit-row {
  margin-top: 22rpx;
  display: flex;
  justify-content: center;
}

.guest-exit-txt {
  font-size: 25rpx;
  color: #8A9099;
  padding: 10rpx 24rpx;
}

.guest-exit-txt:active {
  color: #0E6A4E;
}

/* ============ 使用须知 ============ */
.auth-notice-card {
  margin-top: 30rpx;
  background-color: #EFECE4;
  border-radius: 18rpx;
  padding: 26rpx 28rpx;
}

.notice-title {
  display: block;
  font-size: 22rpx;
  font-weight: 600;
  color: #7A818B;
  letter-spacing: 1rpx;
  margin-bottom: 10rpx;
}

.notice-body {
  font-size: 23rpx;
  color: #6B7280;
  line-height: 1.75;
}

/* ============ 演示账号 ============ */
.quick-prefill-wrap {
  margin-top: auto;
  padding-top: 24rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12rpx;
}

.prefill-title {
  font-size: 21rpx;
  color: #A2A8B0;
  letter-spacing: 0.5rpx;
}

.prefill-btns-row {
  display: flex;
  justify-content: center;
  gap: 16rpx;
}

.prefill-btn {
  background-color: transparent;
  border: 1rpx solid #DAD5CA;
  color: #6B7280;
  font-size: 23rpx;
  height: 64rpx;
  line-height: 62rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 30rpx;
}

.prefill-btn:active {
  background-color: #EFECE4;
  color: #0E6A4E;
  border-color: #0E6A4E;
}
</style>
