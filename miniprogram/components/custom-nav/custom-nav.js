const theme = require("../../utils/theme");

const MODE_META = {
  system: { next: "light", current: "跟随系统", nextLabel: "浅色" },
  light: { next: "dark", current: "浅色", nextLabel: "深色" },
  dark: { next: "system", current: "深色", nextLabel: "跟随系统" }
};

function getNavigationMetrics() {
  const windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
  const menu = wx.getMenuButtonBoundingClientRect();
  const statusBarHeight = windowInfo.statusBarHeight || 0;
  const menuOffset = Math.max(menu.top - statusBarHeight, 4);
  const navigationBarHeight = menu.height + menuOffset * 2;
  const touchSize = Math.max(44, menu.height + 12);
  const visualInset = (touchSize - menu.height) / 2;

  return {
    statusBarHeight,
    navigationBarHeight,
    totalHeight: statusBarHeight + navigationBarHeight,
    menuHeight: menu.height,
    themeTouchSize: touchSize,
    themeTop: menu.top - visualInset,
    themeRight: windowInfo.windowWidth - menu.left + 8
  };
}

Component({
  properties: {
    title: { type: String, value: "nChip" },
    showBack: { type: Boolean, value: false },
    theme: { type: String, value: "light" },
    themeMode: { type: String, value: "system" }
  },
  data: {
    statusBarHeight: 0,
    navigationBarHeight: 44,
    totalHeight: 88,
    menuHeight: 32,
    themeTouchSize: 44,
    themeTop: 44,
    themeRight: 96,
    themeLabel: "当前跟随系统，点击切换为浅色"
  },
  observers: {
    themeMode(mode) {
      const meta = MODE_META[mode] || MODE_META.system;
      this.setData({ themeLabel: `当前${meta.current}，点击切换为${meta.nextLabel}` });
    }
  },
  lifetimes: {
    attached() {
      this.setData(getNavigationMetrics());
      if (wx.onWindowResize) {
        this.handleWindowResize = () => this.setData(getNavigationMetrics());
        wx.onWindowResize(this.handleWindowResize);
      }
    },
    detached() {
      if (this.handleWindowResize && wx.offWindowResize) {
        wx.offWindowResize(this.handleWindowResize);
      }
    }
  },
  methods: {
    cycleTheme() {
      const meta = MODE_META[this.properties.themeMode] || MODE_META.system;
      theme.setMode(meta.next);
    },
    goBack() {
      const pages = typeof getCurrentPages === "function" ? getCurrentPages() : [];
      if (pages.length > 1) {
        wx.navigateBack();
        return;
      }
      wx.reLaunch({ url: "/pages/index/index" });
    }
  }
});
