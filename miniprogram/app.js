const theme = require("./utils/theme");

App({
  onLaunch() {
    theme.init();
  },
  onShow() {
    theme.sync();
  },
  globalData: {
    appName: "nChip"
  }
});
