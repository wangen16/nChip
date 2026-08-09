const theme = require("./utils/theme");
const store = require("./utils/store");
const config = require("./config");
App({
  onLaunch() {
    theme.init();
    if (wx.cloud) {
      wx.cloud.init({
        // one-or 云开发环境；所有 wx.cloud 调用均使用此环境。
        env: config.cloudEnvId,
        traceUser: true
      });
    }
    this.globalData.bootstrapPromise = this.bootstrap();
  },
  onShow() {
    theme.sync();
    this.tryShowSplashAd();
  },
  async bootstrap() {
    try {
      const data = await store.bootstrap();
      this.globalData.bootstrap = data;
      this.tryShowSplashAd();
      return data;
    } catch (error) {
      this.globalData.bootstrapError = error;
      return null;
    }
  },
  async tryShowSplashAd() {
    const adUnitId = config.interstitialAdUnitId;
    const bootstrap = this.globalData.bootstrap;
    if (this.globalData.splashAttempted || !bootstrap || !bootstrap.ad.eligible || !adUnitId || !wx.createInterstitialAd) return;
    this.globalData.splashAttempted = true;
    try {
      const ad = wx.createInterstitialAd({ adUnitId });
      await ad.load();
      await ad.show();
      await store.markSplashShown(bootstrap.ad.day);
    } catch (error) {
      console.warn("Interstitial ad was not shown", error);
    }
  },
  globalData: {
    appName: "nChip",
    bootstrap: null,
    bootstrapPromise: null,
    bootstrapError: null,
    splashAttempted: false
  }
});
