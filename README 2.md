# nChip

线下牌局的临时结算小程序：只记录“我付给谁”，结束时自动生成最少转账方案。金额统一按人民币计算，桌上筹码池是可选功能。

## 运行

使用微信开发者工具导入 `miniprogram/`。当前前端使用本地存储，可直接体验创建、加入、记账、撤销、修正和结算流程；真实多设备同步应接入微信云开发或下方 API。

```bash
cd backend
npm test
npm start
```

后端默认运行于 `http://localhost:3000`，使用内存存储，重启会清空数据。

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
