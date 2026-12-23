# 乱码示波器

[![波形里的采样点逐渐滑到隔壁的位上](docs/screenshot.jpg)](https://hicojuxy.github.io/garble-scope/)

**[打开网页 →](https://hicojuxy.github.io/garble-scope/)**

串口收到一堆乱码时，问题到底出在哪？这个网页把发送端的波形和接收端的采样点画在一起。拖动接收端的时钟偏差，就能看到采样点一位一位滑到隔壁，文字随之变成乱码。

## 可以试的几种情况

- **时钟慢了 6%**：误差逐位累积，停止位读错，芯片报帧错误。
- **波特率设错**：接收端太慢会丢字节，太快会多出字节。
- **编码选错**：每个字节都收对了，但 UTF-8 被当成 GBK，于是「你好」变成「浣犲ソ」。

还可以改校验位和停止位。“复制链接”会把当前设置存进网址，方便发给别人看。

## 仿真的范围

接收器检测到下降沿后，在每一位的正中间采样一次，停止位采样完再等下一个下降沿。8N1 下，接收端波特率允许的偏差约为 −5.0% 到 +5.6%。真实芯片会过采样，发送端也有误差，实际容差通常更小。

## 本地运行

没有依赖，也不用构建。用任意静态服务器打开这个目录即可：

```sh
python -m http.server 8000
```

仿真逻辑在 `sim.js`，界面在 `app.js`。测试用 `node --test`。

---

**Garble Scope** shows why a UART link prints garbage. Drag the receiver's clock error and watch each sample point slide into the wrong bit. The interface is in Chinese.
