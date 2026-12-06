<script setup lang="ts">
import { ref, computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { useUserStore } from '@/stores'
import { storeToRefs } from 'pinia'
import { getStudentProfileApi, updateStudentProfileApi, changeStudentPasswordApi, studentLogoutApi } from '@/api/auth'
import { uploadImageApi } from '@/api/upload'
import { resolveImageUrl } from '@/utils/image'
import { getMyOrdersApi } from '@/api/gift'
import { getUnreadNoticeCountApi } from '@/api/notice'

const userStore = useUserStore()
const { userInfo } = storeToRefs(userStore)

// 待提货核销订单数量（动态统计）
const pendingOrdersCount = ref(0)
// 未读系统通知数量
const unreadNoticeCount = ref(0)

// 编辑资料弹窗状态与表单
const showEditModal = ref(false)
const savingProfile = ref(false)
const formName = ref('')
const formPhone = ref('')
const formGender = ref(1)
// 头像：表单中的待提交值 + 上传中状态
const formAvatar = ref('')
const uploadingAvatar = ref(false)

// 首字头像徽章
const avatarChar = computed(() => {
  if (userInfo.value && userInfo.value.name && userInfo.value.name !== '未登录') {
    return userInfo.value.name.charAt(0)
  }
  return '学'
})

// 刷新最新学生档案与待提货订单统计
const refreshProfile = async () => {
  if (!userStore.isLoggedIn) {
    // 退出登录后必须复位角标，否则红点会继续显示上一个账号的数字
    pendingOrdersCount.value = 0
    unreadNoticeCount.value = 0
    return
  }
  try {
    const profile = await getStudentProfileApi()
    if (profile) {
      userStore.setUserInfo(profile)
    }
  } catch (err) {
    // 忽略刷新非阻塞错误
  }

  // 动态同步真实待提货（状态 1-待提货）订单数量
  try {
    const ordersRes = await getMyOrdersApi({ page: 1, size: 1, status: 1 })
    pendingOrdersCount.value = ordersRes?.total ?? 0
  } catch (err) {
    pendingOrdersCount.value = 0
  }

  // 动态同步未读系统通知数量
  try {
    const noticeCount = await getUnreadNoticeCountApi()
    unreadNoticeCount.value = noticeCount || 0
  } catch (err) {
    unreadNoticeCount.value = 0
  }
}

onShow(() => {
  refreshProfile()
})

// 登录跳转
const handleUserCardClick = () => {
  if (!userStore.isLoggedIn) {
    uni.navigateTo({ url: '/pages/login/index' })
  }
}

// 打开个人资料修改弹窗
const openEditModal = () => {
  if (!userStore.isLoggedIn) {
    uni.navigateTo({ url: '/pages/login/index' })
    return
  }
  formName.value = userInfo.value.name || ''
  formPhone.value = userInfo.value.phone || ''
  formGender.value = userInfo.value.gender ?? 1
  formAvatar.value = userInfo.value.avatar || ''
  showEditModal.value = true
}

const closeEditModal = () => {
  showEditModal.value = false
}

// 选择本地图片并上传至对象存储，成功后仅更新表单待提交值（点“保存修改”才落库）
const handleChooseAvatar = () => {
  if (uploadingAvatar.value) return

  uni.chooseImage({
    count: 1,
    sizeType: ['compressed'],
    sourceType: ['album', 'camera'],
    success: async (res: any) => {
      const filePath: string = res.tempFilePaths?.[0]
      const file = res.tempFiles?.[0]
      const size: number | undefined = file?.size
      // H5 端 tempFilePaths 是 blob: 地址（无扩展名），必须用 tempFiles[0].name 判断格式
      const fileName: string | undefined = file?.name
      if (!filePath) return

      uploadingAvatar.value = true
      uni.showLoading({ title: '上传中...', mask: true })
      try {
        const url = await uploadImageApi(filePath, size, fileName)
        uni.hideLoading()
        formAvatar.value = url
        uni.showToast({ title: '头像上传成功', icon: 'success' })
      } catch (err: any) {
        uni.hideLoading()
        uni.showToast({ title: err?.message || '头像上传失败', icon: 'none' })
      } finally {
        uploadingAvatar.value = false
      }
    },
    fail: () => {
      // 用户主动取消选择，无需提示
    }
  })
}

// 提交个人资料修改
const handleSaveProfile = async () => {
  const nameTrimmed = formName.value.trim()
  const phoneTrimmed = formPhone.value.trim()

  if (!nameTrimmed) {
    uni.showToast({ title: '姓名/昵称不能为空', icon: 'none' })
    return
  }
  if (!phoneTrimmed) {
    uni.showToast({ title: '联系电话不能为空', icon: 'none' })
    return
  }
  if (!/^1[3-9]\d{9}$/.test(phoneTrimmed)) {
    uni.showToast({ title: '请输入有效的11位手机号', icon: 'none' })
    return
  }

  savingProfile.value = true
  try {
    const updated = await updateStudentProfileApi({
      name: nameTrimmed,
      phone: phoneTrimmed,
      gender: formGender.value,
      avatar: formAvatar.value
    })
    // 同步更新全局 Pinia 与 Storage
    userStore.setUserInfo({
      name: updated.name || nameTrimmed,
      phone: updated.phone || phoneTrimmed,
      gender: updated.gender ?? formGender.value,
      avatar: updated.avatar || formAvatar.value
    })
    uni.showToast({ title: '个人资料保存成功', icon: 'success' })
    showEditModal.value = false
  } catch (err: any) {
    uni.showToast({ title: err.message || '保存失败，请稍后重试', icon: 'none' })
  } finally {
    savingProfile.value = false
  }
}

// 修改登录密码弹窗状态与表单
const showPasswordModal = ref(false)
const changingPassword = ref(false)
const oldPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')

const openPasswordModal = () => {
  if (!userStore.isLoggedIn) {
    uni.showToast({ title: '请先登录后再修改密码', icon: 'none' })
    setTimeout(() => {
      uni.navigateTo({ url: '/pages/login/index' })
    }, 700)
    return
  }
  oldPassword.value = ''
  newPassword.value = ''
  confirmPassword.value = ''
  showPasswordModal.value = true
}

const closePasswordModal = () => {
  if (changingPassword.value) return
  showPasswordModal.value = false
  oldPassword.value = ''
  newPassword.value = ''
  confirmPassword.value = ''
}

const handlePasswordSubmit = async () => {
  const oldPwd = oldPassword.value.trim()
  const newPwd = newPassword.value.trim()
  const confirmPwd = confirmPassword.value.trim()

  if (!oldPwd) {
    uni.showToast({ title: '请输入原登录密码', icon: 'none' })
    return
  }
  if (!newPwd) {
    uni.showToast({ title: '请输入新密码', icon: 'none' })
    return
  }
  if (newPwd.length < 6) {
    uni.showToast({ title: '新密码不能少于6位', icon: 'none' })
    return
  }
  if (newPwd === oldPwd) {
    uni.showToast({ title: '新密码不能与原密码相同', icon: 'none' })
    return
  }
  if (newPwd !== confirmPwd) {
    uni.showToast({ title: '两次新密码输入不一致', icon: 'none' })
    return
  }

  changingPassword.value = true
  try {
    await changeStudentPasswordApi({
      oldPassword: oldPwd,
      newPassword: newPwd,
      confirmPassword: confirmPwd
    })
    uni.showToast({ title: '密码修改成功，请牢记', icon: 'success' })
    showPasswordModal.value = false
    oldPassword.value = ''
    newPassword.value = ''
    confirmPassword.value = ''
  } catch (err: any) {
    uni.showToast({ title: err.message || '修改失败，请重试', icon: 'none' })
  } finally {
    changingPassword.value = false
  }
}

// 退出登录
const handleLogout = () => {
  uni.showModal({
    title: '提示',
    content: '确认退出当前学籍账号吗？',
    confirmText: '退出',
    cancelText: '取消',
    success: (res) => {
      if (res.confirm) {
        studentLogoutApi().catch(() => {})
        userStore.logout()
        pendingOrdersCount.value = 0
        unreadNoticeCount.value = 0
        uni.showToast({ title: '已退出登录', icon: 'none' })
        setTimeout(() => {
          uni.navigateTo({ url: '/pages/login/index' })
        }, 500)
      }
    }
  })
}

// 页面导航安全封装
/**
 * 未登录也能自由进入的页面：
 * - 积分商城 / 礼品详情：游客可浏览商品（礼品域免登录）
 * - 排行榜：公开榜单，用于激励非登录用户
 * - 活动大厅：tabBar 首页
 * - 登录页：否则会形成"点入口→跳登录→又被拦"的死循环
 * 其余入口（我的活动、兑换订单、积分流水、通知、证书…）均为个人数据，未登录一律引导登录。
 */
const GUEST_ALLOWED = [
  '/pages/login/index',
  '/pages/activity/index',
  '/pages/gift/index',
  '/pages/gift/detail',
  '/pages/rank/index'
]

const navTo = (url: string) => {
  if (!userStore.isLoggedIn) {
    const allowed = GUEST_ALLOWED.some((p) => url === p || url.startsWith(`${p}?`))
    if (!allowed) {
      uni.showToast({ title: '请先登录后再查看', icon: 'none' })
      setTimeout(() => uni.navigateTo({ url: '/pages/login/index' }), 700)
      return
    }
  }
  if (['/pages/activity/index', '/pages/gift/index', '/pages/rank/index', '/pages/my/index'].includes(url)) {
    uni.switchTab({ url })
  } else {
    uni.navigateTo({ url })
  }
}
</script>

<template>
  <view class="my-page">
    <!-- 学生信息区 -->
    <view class="profile-card" @click="handleUserCardClick">
      <view class="profile-avatar-box">
        <image
          v-if="userInfo.avatar"
          class="avatar-img"
          :src="resolveImageUrl(userInfo.avatar)"
          mode="aspectFill"
        />
        <app-icon v-else-if="!userStore.isLoggedIn" name="graduate" :size="48" color="#0E6A4E" stroke-width="1.6" />
        <view v-else class="profile-avatar-letter">
          {{ avatarChar }}
        </view>
      </view>

      <view class="user-meta-box">
        <view class="name-line">
          <text class="user-name">{{ userStore.isLoggedIn ? userInfo.name : '点击登录 / 认证学号' }}</text>
          <text v-if="userStore.isLoggedIn" class="badge-certified">已认证</text>
        </view>
        <view class="user-sub-line">
          {{ userInfo.studentNo ? `学号 ${userInfo.studentNo}` : '登录后查看学号与积分' }}
          <text v-if="userInfo.college"> · {{ userInfo.college }}</text>
        </view>
        <view v-if="userInfo.className || userInfo.major" class="user-class-line">
          {{ userInfo.major || '' }} {{ userInfo.className || '' }}
        </view>
      </view>

      <view v-if="userStore.isLoggedIn" class="edit-profile-btn" @click.stop="openEditModal">
        <text>编辑</text>
      </view>
    </view>

    <!-- 积分看板 -->
    <view class="dual-points-card" v-if="userStore.isLoggedIn">
      <view class="point-box cur" @click="navTo('/pages/my/points')">
        <text class="point-box-title">可用积分</text>
        <text class="point-box-val">{{ userInfo.currentPoints }}</text>
        <view class="point-box-sub">
          <text>去兑换</text>
          <app-icon name="chevron-right" :size="20" color="#9AA1AB" />
        </view>
      </view>

      <view class="points-divider" />

      <view class="point-box tot" @click="navTo('/pages/rank/index')">
        <text class="point-box-title">累计总积分</text>
        <text class="point-box-val">{{ userInfo.totalPoints }}</text>
        <view class="point-box-sub">
          <text>全校排名</text>
          <app-icon name="chevron-right" :size="20" color="#9AA1AB" />
        </view>
      </view>
    </view>

    <view class="login-guide-card" v-else @click="navTo('/pages/login/index')">
      <view class="lg-main">
        <text class="lg-title">登录后查看积分与排名</text>
        <text class="lg-sub">使用学号与统一认证密码登录</text>
      </view>
      <view class="lg-action">立即登录</view>
    </view>

    <!-- 常用功能 -->
    <view class="grid-action-menu">
      <view class="grid-slot" @click="navTo('/pages/activity/records')">
        <view class="grid-icon-round">
          <app-icon name="calendar" :size="40" color="#4A5058" />
        </view>
        <text class="slot-text">我的活动</text>
      </view>

      <view class="grid-slot" @click="navTo('/pages/my/orders')">
        <view class="grid-icon-round">
          <app-icon name="package" :size="40" color="#4A5058" />
          <view v-if="pendingOrdersCount > 0" class="badge-dot">{{ pendingOrdersCount }}</view>
        </view>
        <text class="slot-text">兑换订单</text>
      </view>

      <view class="grid-slot" @click="navTo('/pages/my/points')">
        <view class="grid-icon-round">
          <app-icon name="coins" :size="40" color="#4A5058" />
        </view>
        <text class="slot-text">积分流水</text>
      </view>

      <view class="grid-slot" @click="openEditModal">
        <view class="grid-icon-round">
          <app-icon name="user" :size="40" color="#4A5058" />
        </view>
        <text class="slot-text">资料设置</text>
      </view>
    </view>

    <!-- 功能列表 -->
    <view class="cell-menu-list">
      <view class="cell-menu-item" @click="openEditModal">
        <view class="cell-left-part">
          <app-icon name="file-text" :size="36" color="#8A9099" />
          <text class="cell-title">学籍档案与联系电话</text>
        </view>
        <view class="cell-right-part">
          <text class="cell-sub-text">{{ userInfo.phone || '待完善' }}</text>
          <app-icon name="chevron-right" :size="24" color="#C3C8CF" />
        </view>
      </view>

      <view class="cell-menu-item" @click="navTo('/pages/my/orders')">
        <view class="cell-left-part">
          <app-icon name="qrcode" :size="36" color="#8A9099" />
          <text class="cell-title">提货核销凭证</text>
        </view>
        <view class="cell-right-part">
          <text v-if="pendingOrdersCount > 0" class="cell-sub-warning">{{ pendingOrdersCount }} 件待提货</text>
          <text v-else class="cell-sub-text">暂无待提货</text>
          <app-icon name="chevron-right" :size="24" color="#C3C8CF" />
        </view>
      </view>

      <view class="cell-menu-item" @click="navTo('/pages/notice/index')">
        <view class="cell-left-part">
          <app-icon name="bell" :size="36" color="#8A9099" />
          <text class="cell-title">通知中心</text>
        </view>
        <view class="cell-right-part">
          <text v-if="unreadNoticeCount > 0" class="cell-sub-warning">{{ unreadNoticeCount }} 条未读</text>
          <text v-else class="cell-sub-text">暂无未读</text>
          <app-icon name="chevron-right" :size="24" color="#C3C8CF" />
        </view>
      </view>

      <view class="cell-menu-item" @click="navTo('/pages/certificate/index')">
        <view class="cell-left-part">
          <app-icon name="certificate" :size="36" color="#8A9099" />
          <text class="cell-title">我的电子证书</text>
        </view>
        <view class="cell-right-part">
          <text class="cell-sub-text">结项认证</text>
          <app-icon name="chevron-right" :size="24" color="#C3C8CF" />
        </view>
      </view>

      <view class="cell-menu-item" @click="navTo('/pages/rank/index')">
        <view class="cell-left-part">
          <app-icon name="trophy" :size="36" color="#8A9099" />
          <text class="cell-title">全校积分排行榜</text>
        </view>
        <view class="cell-right-part">
          <text class="cell-sub-text">查看排名</text>
          <app-icon name="chevron-right" :size="24" color="#C3C8CF" />
        </view>
      </view>

      <view class="cell-menu-item" @click="navTo('/pages/ai-chat/index')">
        <view class="cell-left-part">
          <app-icon name="bot" :size="36" color="#8A9099" />
          <text class="cell-title">AI 智能助手</text>
        </view>
        <view class="cell-right-part">
          <text class="cell-sub-ai">在线问答</text>
          <app-icon name="chevron-right" :size="24" color="#C3C8CF" />
        </view>
      </view>

      <view class="cell-menu-item" @click="openPasswordModal">
        <view class="cell-left-part">
          <app-icon name="lock" :size="36" color="#8A9099" />
          <text class="cell-title">修改登录密码</text>
        </view>
        <view class="cell-right-part">
          <app-icon name="chevron-right" :size="24" color="#C3C8CF" />
        </view>
      </view>
    </view>

    <!-- 退出登录 -->
    <view v-if="userStore.isLoggedIn" class="logout-wrap">
      <button class="logout-btn" @click="handleLogout">退出当前账号</button>
    </view>

    <!-- 编辑资料弹窗 -->
    <view v-if="showEditModal" class="modal-backdrop" @click="closeEditModal">
      <view class="modal-card" @click.stop>
        <view class="modal-header">
          <text class="modal-title">个人资料</text>
          <text class="modal-close-x" @click="closeEditModal">×</text>
        </view>

        <view class="modal-body">
          <!-- 只读学籍信息 -->
          <view class="form-item readonly">
            <text class="form-label">学号（唯一认证）</text>
            <view class="form-val-readonly">{{ userInfo.studentNo }}</view>
          </view>
          <view class="form-item readonly">
            <text class="form-label">院系班级</text>
            <view class="form-val-readonly">
              {{ userInfo.college || '未绑定学院' }} · {{ userInfo.className || '未绑定班级' }}
            </view>
          </view>

          <!-- 头像 -->
          <view class="form-item">
            <text class="form-label">头像</text>
            <view class="avatar-upload-row">
              <view class="avatar-preview" @click="handleChooseAvatar">
                <image
                  v-if="formAvatar"
                  class="avatar-preview-img"
                  :src="resolveImageUrl(formAvatar)"
                  mode="aspectFill"
                />
                <text v-else class="avatar-preview-letter">{{ avatarChar }}</text>
              </view>
              <view class="avatar-upload-meta">
                <view
                  class="avatar-upload-btn"
                  :class="{ 'is-busy': uploadingAvatar }"
                  @click="handleChooseAvatar"
                >
                  <app-icon name="camera" :size="26" color="#0E6A4E" />
                  <text>{{ uploadingAvatar ? '上传中...' : formAvatar ? '更换照片' : '选择照片' }}</text>
                </view>
                <text class="avatar-upload-tip">jpg / png / webp，不超过 5MB</text>
              </view>
            </view>
          </view>

          <view class="form-item">
            <text class="form-label">姓名 / 昵称 <text class="required">*</text></text>
            <input
              class="form-input"
              v-model="formName"
              placeholder="请输入姓名或昵称"
              placeholder-class="input-placeholder"
              maxlength="20"
            />
          </view>

          <view class="form-item">
            <text class="form-label">联系电话 <text class="required">*</text></text>
            <input
              class="form-input"
              v-model="formPhone"
              type="number"
              placeholder="用于提货与通知"
              placeholder-class="input-placeholder"
              maxlength="11"
            />
          </view>

          <view class="form-item">
            <text class="form-label">性别</text>
            <view class="gender-radio-group">
              <view
                :class="['radio-pill', formGender === 1 ? 'active' : '']"
                @click="formGender = 1"
              >
                男
              </view>
              <view
                :class="['radio-pill', formGender === 2 ? 'active' : '']"
                @click="formGender = 2"
              >
                女
              </view>
            </view>
          </view>
        </view>

        <view class="modal-footer">
          <button class="modal-cancel-btn" @click="closeEditModal">取消</button>
          <button
            class="modal-submit-btn"
            :loading="savingProfile"
            :disabled="savingProfile"
            @click="handleSaveProfile"
          >
            保存
          </button>
        </view>
      </view>
    </view>

    <!-- 修改密码弹窗 -->
    <view v-if="showPasswordModal" class="modal-backdrop" @click="closePasswordModal">
      <view class="modal-card" @click.stop>
        <view class="modal-header">
          <text class="modal-title">修改密码</text>
          <text class="modal-close-x" @click="closePasswordModal">×</text>
        </view>

        <view class="modal-body">
          <view class="account-hint-pill">
            <text class="hint-label">当前账号</text>
            <text class="hint-val">{{ userInfo.name || '学生' }} · {{ userInfo.studentNo || '未登录' }}</text>
          </view>

          <view class="form-item">
            <text class="form-label">原密码 <text class="required">*</text></text>
            <input
              class="form-input"
              v-model="oldPassword"
              password
              placeholder="当前登录密码"
              placeholder-class="input-placeholder"
              maxlength="32"
            />
          </view>

          <view class="form-item">
            <text class="form-label">新密码 <text class="required">*</text></text>
            <input
              class="form-input"
              v-model="newPassword"
              password
              placeholder="至少 6 位"
              placeholder-class="input-placeholder"
              maxlength="32"
            />
          </view>

          <view class="form-item">
            <text class="form-label">确认新密码 <text class="required">*</text></text>
            <input
              class="form-input"
              v-model="confirmPassword"
              password
              placeholder="再次输入新密码"
              placeholder-class="input-placeholder"
              maxlength="32"
            />
          </view>
        </view>

        <view class="modal-footer">
          <button class="modal-cancel-btn" @click="closePasswordModal">取消</button>
          <button
            class="modal-submit-btn"
            :loading="changingPassword"
            :disabled="changingPassword"
            @click="handlePasswordSubmit"
          >
            确认修改
          </button>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.my-page {
  min-height: 100vh;
  background-color: #F5F3EE;
  padding-bottom: 80rpx;
}

/* ============ 学生信息 ============ */
.profile-card {
  display: flex;
  align-items: center;
  gap: 24rpx;
  margin: 24rpx 32rpx 0;
  padding: 36rpx 30rpx;
  background-color: #FFFFFF;
  border: 1rpx solid #ECE9E2;
  border-radius: 24rpx;
}

.profile-avatar-box {
  flex-shrink: 0;
}

.profile-avatar-letter {
  width: 108rpx;
  height: 108rpx;
  border-radius: 50%;
  background-color: #E4F0EB;
  color: #0E6A4E;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 42rpx;
  font-weight: 600;
}

.avatar-img {
  width: 108rpx;
  height: 108rpx;
  border-radius: 50%;
}

.user-meta-box {
  flex: 1;
  min-width: 0;
}

.name-line {
  display: flex;
  align-items: center;
  gap: 14rpx;
}

.user-name {
  font-size: 36rpx;
  font-weight: 700;
  color: #1D2129;
  letter-spacing: 0.5rpx;
}

.badge-certified {
  font-size: 18rpx;
  color: #0E6A4E;
  background-color: #E4F0EB;
  padding: 3rpx 12rpx;
  border-radius: 8rpx;
  font-weight: 500;
  flex-shrink: 0;
}

.user-sub-line {
  font-size: 23rpx;
  color: #7A818B;
  margin-top: 10rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-class-line {
  font-size: 21rpx;
  color: #A2A8B0;
  margin-top: 6rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.edit-profile-btn {
  flex-shrink: 0;
  font-size: 23rpx;
  color: #7A818B;
  padding: 10rpx 0 10rpx 10rpx;
}

/* ============ 积分看板 ============ */
.dual-points-card {
  margin: 20rpx 32rpx 0;
  background-color: #FFFFFF;
  border: 1rpx solid #ECE9E2;
  border-radius: 24rpx;
  padding: 30rpx 8rpx;
  display: flex;
  align-items: stretch;
}

.point-box {
  flex: 1;
  padding: 4rpx 28rpx;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.point-box:active {
  opacity: 0.7;
}

.points-divider {
  width: 1rpx;
  background-color: #F1EEE7;
  margin: 6rpx 0;
}

.point-box-title {
  font-size: 22rpx;
  color: #8A9099;
}

.point-box-val {
  font-size: 52rpx;
  font-weight: 700;
  line-height: 1.2;
  margin: 10rpx 0 8rpx;
  color: #1D2129;
  font-variant-numeric: tabular-nums;
  letter-spacing: -1rpx;
}

.point-box-sub {
  display: flex;
  align-items: center;
  gap: 2rpx;
  font-size: 20rpx;
  color: #9AA1AB;
}

/* 未登录引导 */
.login-guide-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 20rpx 32rpx 0;
  padding: 32rpx 30rpx;
  background-color: #0C4B38;
  border-radius: 24rpx;
}

.lg-main {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.lg-title {
  font-size: 30rpx;
  font-weight: 700;
  color: #F6F3EC;
}

.lg-sub {
  font-size: 22rpx;
  color: rgba(246, 243, 236, 0.6);
}

.lg-action {
  flex-shrink: 0;
  font-size: 24rpx;
  font-weight: 600;
  color: #0C4B38;
  background-color: #F6F3EC;
  padding: 12rpx 26rpx;
  border-radius: 12rpx;
}

/* ============ 四宫格 ============ */
.grid-action-menu {
  margin: 20rpx 32rpx 0;
  background-color: #FFFFFF;
  border: 1rpx solid #ECE9E2;
  border-radius: 24rpx;
  padding: 30rpx 12rpx 26rpx;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
}

.grid-slot {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14rpx;
}

.grid-slot:active {
  opacity: 0.7;
}

.grid-icon-round {
  width: 84rpx;
  height: 84rpx;
  border-radius: 22rpx;
  background-color: #F5F3EE;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}

.badge-dot {
  position: absolute;
  top: -8rpx;
  right: -8rpx;
  background-color: #B23B33;
  color: #FFFFFF;
  font-size: 18rpx;
  min-width: 30rpx;
  height: 30rpx;
  line-height: 26rpx;
  border-radius: 15rpx;
  text-align: center;
  padding: 0 6rpx;
  font-weight: 600;
  border: 2rpx solid #FFFFFF;
}

.slot-text {
  font-size: 23rpx;
  color: #4A5058;
}

/* ============ 列表菜单 ============ */
.cell-menu-list {
  margin: 20rpx 32rpx 0;
  background-color: #FFFFFF;
  border: 1rpx solid #ECE9E2;
  border-radius: 24rpx;
  overflow: hidden;
}

.cell-menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 27rpx 28rpx;
  border-bottom: 1rpx solid #F5F2EB;
}

.cell-menu-item:last-child {
  border-bottom: none;
}

.cell-menu-item:active {
  background-color: #FAF9F6;
}

.cell-left-part {
  display: flex;
  align-items: center;
  gap: 18rpx;
  min-width: 0;
}

.cell-title {
  font-size: 27rpx;
  color: #1D2129;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-right-part {
  display: flex;
  align-items: center;
  gap: 4rpx;
  flex-shrink: 0;
}

.cell-sub-text {
  font-size: 23rpx;
  color: #A2A8B0;
}

.cell-sub-warning {
  font-size: 23rpx;
  color: #A06A17;
}

.cell-sub-ai {
  font-size: 23rpx;
  color: #0E6A4E;
}

/* ============ 退出登录 ============ */
.logout-wrap {
  margin: 28rpx 32rpx 0;
}

.logout-btn {
  background-color: #FFFFFF;
  color: #B23B33;
  border: 1rpx solid #ECE9E2;
  border-radius: 999rpx;
  font-size: 27rpx;
  font-weight: 500;
  height: 88rpx;
  line-height: 86rpx;
}

.logout-btn::after {
  border: none;
}

.logout-btn:active {
  background-color: #FAF6F5;
}

/* ============ 弹窗 ============ */
.modal-backdrop {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(17, 20, 24, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 999;
  padding: 40rpx;
}

.modal-card {
  width: 100%;
  max-width: 640rpx;
  background: #FFFFFF;
  border-radius: 28rpx;
  overflow: hidden;
  max-height: 86vh;
  display: flex;
  flex-direction: column;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 34rpx 34rpx 20rpx;
  flex-shrink: 0;
}

.modal-title {
  font-size: 32rpx;
  font-weight: 700;
  color: #1D2129;
}

.modal-close-x {
  font-size: 44rpx;
  line-height: 1;
  color: #B4B9C0;
  padding: 0 8rpx;
}

.modal-body {
  padding: 8rpx 34rpx 12rpx;
  overflow-y: auto;
  flex: 1;
  min-height: 0;
}

.form-item {
  margin-bottom: 26rpx;
}

.form-item.readonly {
  background-color: #FAF9F6;
  padding: 18rpx 22rpx;
  border-radius: 14rpx;
}

.form-item.readonly .form-label {
  margin-bottom: 6rpx;
}

.avatar-upload-row {
  display: flex;
  align-items: center;
  gap: 22rpx;
}

.avatar-preview {
  width: 120rpx;
  height: 120rpx;
  border-radius: 50%;
  background: #E4F0EB;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
}

.avatar-preview-img {
  width: 100%;
  height: 100%;
}

.avatar-preview-letter {
  font-size: 44rpx;
  font-weight: 600;
  color: #0E6A4E;
}

.avatar-upload-meta {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
  flex: 1;
}

.avatar-upload-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8rpx;
  align-self: flex-start;
  padding: 12rpx 24rpx;
  border-radius: 999rpx;
  background-color: #E4F0EB;
  color: #0E6A4E;
  font-size: 23rpx;
  font-weight: 600;
}

.avatar-upload-btn.is-busy {
  opacity: 0.6;
}

.avatar-upload-tip {
  font-size: 20rpx;
  color: #A2A8B0;
}

.form-label {
  display: block;
  font-size: 23rpx;
  font-weight: 500;
  color: #7A818B;
  margin-bottom: 10rpx;
}

.required {
  color: #B23B33;
}

.form-val-readonly {
  font-size: 26rpx;
  color: #4A5058;
}

.account-hint-pill {
  background-color: #FAF9F6;
  border-radius: 14rpx;
  padding: 18rpx 22rpx;
  margin-bottom: 26rpx;
  font-size: 24rpx;
  display: flex;
  align-items: center;
  gap: 10rpx;
}

.hint-label {
  color: #8A9099;
}

.hint-val {
  color: #1D2129;
  font-weight: 600;
}

.form-input {
  width: 100%;
  height: 84rpx;
  background-color: #FAF9F6;
  border: 1rpx solid #ECE9E2;
  border-radius: 14rpx;
  padding: 0 22rpx;
  font-size: 27rpx;
  color: #1D2129;
}

.input-placeholder {
  color: #B4B9C0;
}

.gender-radio-group {
  display: flex;
  gap: 16rpx;
}

.radio-pill {
  flex: 1;
  text-align: center;
  padding: 18rpx 0;
  background-color: #FAF9F6;
  border: 1rpx solid #ECE9E2;
  border-radius: 14rpx;
  font-size: 26rpx;
  color: #7A818B;
}

.radio-pill.active {
  background-color: #E4F0EB;
  border-color: #0E6A4E;
  color: #0E6A4E;
  font-weight: 600;
}

.modal-footer {
  display: flex;
  gap: 18rpx;
  padding: 20rpx 34rpx 34rpx;
  flex-shrink: 0;
}

.modal-cancel-btn {
  flex: 1;
  background-color: #F5F3EE;
  color: #4A5058;
  font-size: 27rpx;
  height: 84rpx;
  line-height: 84rpx;
  border-radius: 16rpx;
  font-weight: 500;
  border: none;
  margin: 0;
}

.modal-cancel-btn::after {
  border: none;
}

.modal-submit-btn {
  flex: 1;
  background-color: #0E6A4E;
  color: #FFFFFF;
  font-size: 27rpx;
  font-weight: 600;
  height: 84rpx;
  line-height: 84rpx;
  border-radius: 16rpx;
  border: none;
  margin: 0;
}

.modal-submit-btn::after {
  border: none;
}
</style>
