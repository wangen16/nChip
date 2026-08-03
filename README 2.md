# nChip

线下牌局的临时结算小程序：只记录“我付给谁”，结束时自动生成最少转账方案。金额统一按人民币计算，桌上筹码池是可选功能。

## 运行

使用微信开发者工具导入项目根目录，并上传部署 `cloudfunctions/chipApi`。当前版本使用微信云数据库同步创建、加入、记账、撤销、修正和结算流程。

部署、集合、索引、触发器和广告位配置见根目录 `README.md`。

## 主要 API

写接口需要携带 `x-nchip-openid`。生产环境应由微信云函数上下文提供身份，不应信任客户端传入的付款人。

- `POST /rooms`
- `POST /rooms/:roomCode/join`
- `GET /rooms/:roomId`
- `POST /rooms/:roomId/transfers`
- `POST /rooms/:roomId/table/collect`
- `POST /rooms/:roomId/transfers/undo-recent`
- `POST /rooms/:roomId/transfers/:transferId/reverse`
- `GET /rooms/:roomId/settlement`
- `POST /rooms/:roomId/close`
