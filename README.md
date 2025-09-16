# reMarkable Manager

一个用于管理 reMarkable 设备字体和壁纸的 macOS Electron 应用。

## 功能特性

- **SSH 连接**: 通过 SSH 安全连接到 reMarkable 设备
- **字体管理**:
  - 从内置字体库选择字体进行安装
  - 支持自定义字体文件上传
  - 自动处理字体安装和激活
- **壁纸设置**:
  - 选择图片设置为设备壁纸
  - 支持恢复默认壁纸

## 开发

### 安装依赖
```bash
npm install
```

### 运行应用
```bash
npm start
```

### 构建应用
```bash
npm run build
```

### 打包 macOS 应用
```bash
npm run dist
```

## 使用说明

1. 启动应用后，输入设备的 IP 地址和密码进行连接
2. 连接成功后可以：
   - 在字体管理标签页选择和安装字体
   - 在壁纸设置标签页设置设备壁纸

## 技术栈

- Electron
- Node.js
- SSH2

## 许可证

MIT

---
Co-Authored-By: Efflora <noreply@efflora.ai>