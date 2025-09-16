const { contextBridge, ipcRenderer } = require('electron');

// 安全地暴露 API 到渲染进程
contextBridge.exposeInMainWorld('electronAPI', {
  // SSH 连接相关
  connectSSH: (credentials) => ipcRenderer.invoke('connect-ssh', credentials),
  disconnectSSH: () => ipcRenderer.invoke('disconnect-ssh'),
  testNetwork: (ip) => ipcRenderer.invoke('test-network', ip),

  // 字体管理相关
  getBuiltinFonts: () => ipcRenderer.invoke('get-builtin-fonts'),
  installFonts: (fontPaths) => ipcRenderer.invoke('install-fonts', fontPaths),
  selectCustomFonts: () => ipcRenderer.invoke('select-custom-fonts'),

  // 壁纸管理相关
  selectWallpaper: () => ipcRenderer.invoke('select-wallpaper'),
  setWallpaper: (imagePath, deviceType, cropParams) => ipcRenderer.invoke('set-wallpaper', imagePath, deviceType, cropParams),
  restoreDefaultWallpaper: () => ipcRenderer.invoke('restore-default-wallpaper')
});