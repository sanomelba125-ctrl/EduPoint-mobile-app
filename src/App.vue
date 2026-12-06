<script setup lang="ts">
import { onLaunch, onShow, onHide } from '@dcloudio/uni-app'
import { useUserStore } from '@/stores/user'
import { initStudentWebSocket } from '@/utils/websocket'

onLaunch(() => {
  console.log('App Launch: 学生活动打卡移动端启动')
  const userStore = useUserStore()
  if (userStore.isLoggedIn && userStore.userInfo?.id) {
    initStudentWebSocket(userStore.userInfo.id)
  }
})

onShow(() => {
  console.log('App Show')
  const userStore = useUserStore()
  if (userStore.isLoggedIn && userStore.userInfo?.id) {
    initStudentWebSocket(userStore.userInfo.id)
  }
})

onHide(() => {
  console.log('App Hide')
})
</script>

<style>
/* 全局设计基准：暖纸底 + 墨色文字 + 松绿品牌色（2026-12 移动端视觉改版） */
page {
  background-color: #F5F3EE;
  color: #1D2129;
  font-family: -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, 'PingFang SC', 'Segoe UI', Arial, Roboto, sans-serif;
  box-sizing: border-box;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

view, text, image, input, button, textarea, scroll-view {
  box-sizing: border-box;
}

/* 数字统一使用等宽数位，保证余额、积分、排名纵向对齐 */
.num {
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum';
}
</style>
