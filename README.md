# nChip 微信云开发版

线下牌局临时结算小程序。牌局、成员和流水以微信云数据库为唯一数据源，云函数通过微信 `OPENID` 识别用户，不信任客户端传入的付款人身份。

## 已实现

- 微信昵称输入能力与 `chooseAvatar` 头像选择；未选头像时使用昵称首字和稳定背景色。
- 创建、加入、记分、桌上筹码、撤销、反向修正、结算和结束牌局的完整云端 API。
- 同一牌局昵称唯一，事务防止并发重名；`requestId` 防止重复记分。
- 房间页每 5 秒同步云端状态。
- 北京时间每日首次进入的微信插屏广告；存在进行中牌局时跳过。
- 创建或最后一笔有效记分后 3 小时无新记分，牌局自动转为只读。
- 小程序内问题反馈，支持问题分类、文字描述、最多 3 张截图和错误页面上下文。

## 部署

1. 使用微信开发者工具导入项目根目录并开通云开发环境。
   - 多个小程序共用此环境时，需属于同一主体，并在云开发控制台为其他小程序开启“环境共享”授权。
2. 右键 `cloudfunctions/chipApi`，选择“上传并部署：云端安装依赖”。云函数首次运行会创建 `chip_users`、`chip_rooms`、`chip_members`、`chip_transfers`、`chip_roomNicknames`、`chip_adImpressions`、`chip_feedbacks` 集合。旧的无前缀资源不会被读取、迁移或删除。
3. 建立以下联合索引：
   - `chip_rooms`：`status` 升序、`lastScoreAt` 升序。
   - `chip_transfers`：`roomId` 升序、`createdAt` 降序、`_id` 降序（旧房间兼容分页与同毫秒稳定排序）。
   - `chip_transfers`：`roomId` 升序、`sequence` 降序（新版房间的稳定流水分页）。
   - `chip_transfers`：`roomId` 升序、`createdByMemberId` 升序、`status` 升序、`createdAt` 降序（5 秒撤销）。
4. 将所有业务集合的客户端数据库权限设为不可直接读写；所有业务访问均通过云函数完成。
5. 右键云函数并上传触发器。`config.json` 已配置每 5 分钟执行一次 `expireInactiveRooms`。
6. 在微信流量主后台创建插屏广告位，将实际 `adUnitId` 填入 `miniprogram/config.js`。留空时应用正常运行但不展示广告。
7. 头像存储目录为 `chip/avatars/`；按运营需要配置云存储生命周期和文件审核策略。
8. 反馈截图存储在 `chip/feedback/` 目录，反馈记录可在云开发控制台的 `chip_feedbacks` 集合查看；上线前需为该目录配置合适的内容审核和生命周期策略。
9. 房间小程序码存储在 `chip/room-codes/`，首次打开“房间码”时生成并缓存；云函数需保留 `wxacode.get` 权限。

## 云函数接口

统一请求为 `{ type, data }`，统一响应为 `{ success, data, errorCode, message }`。

`bootstrap`、`saveProfile`、`createRoom`、`joinRoom`、`listRooms`、`getRoom`、`getRoomQrCode`、`listTransfers`、`recordPayment`、`collectTable`、`undoRecent`、`reverseTransfer`、`closeRoom`、`migrateRoomLedger`、`markSplashShown`、`submitFeedback` 和定时任务 `expireInactiveRooms`。

`getRoom` 只返回结算快照和最多 5 条最近流水，并支持通过 `knownStateVersion` 检查增量变化；`listTransfers` 默认按 30 条进行稳定游标分页，单页最多 50 条。旧房间缺少结算快照时会带版本校验自动补建；旧房间在关闭后可由房主调用 `migrateRoomLedger` 回填流水序号，迁移完成前继续使用兼容分页，不影响查看。

所有金额都以整数分计算。记账、桌上筹码收取、撤销、修正、余额快照和房间版本在同一事务内更新；结束房间前会重新读取全部有效流水进行逐分复核，复核期间如有新记账则不会使用旧结果关闭房间。

## 测试

```bash
cd cloudfunctions/chipApi
npm test
```

上线前还应在两台真机上验证头像上传、分享加入、跨设备同步和真实广告位；开发者工具无法完整模拟微信广告展示。
