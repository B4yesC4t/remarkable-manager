const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs').promises;
const { Client } = require('ssh2');

let mainWindow;
let sshConnection = null;

// 创建主窗口
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    titleBarStyle: 'hiddenInset',
    resizable: false
  });

  mainWindow.loadFile('index.html');

  // 开发时打开控制台
  if (process.env.NODE_ENV === 'development') {
    mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (sshConnection) {
    sshConnection.end();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// SSH 连接处理
ipcMain.handle('connect-ssh', async (event, { ip, username, password }) => {
  return new Promise((resolve) => {
    const conn = new Client();

    conn.on('ready', () => {
      sshConnection = conn;
      resolve({ success: true, message: '连接成功' });
    })
    .on('error', (err) => {
      console.error('SSH连接错误:', err);
      resolve({ success: false, message: `连接失败: ${err.message}` });
    })
    .connect({
      host: ip,
      port: 22,
      username: username || 'root',
      password: password,
      readyTimeout: 20000, // 20秒超时
      algorithms: {
        serverHostKey: ['rsa-sha2-512', 'rsa-sha2-256', 'ssh-rsa', 'ecdsa-sha2-nistp256', 'ssh-ed25519'],
        cipher: ['aes128-gcm', 'aes128-gcm@openssh.com', 'aes256-gcm', 'aes256-gcm@openssh.com', 'aes128-ctr', 'aes192-ctr', 'aes256-ctr']
      }
    });
  });
});

// 断开 SSH 连接
ipcMain.handle('disconnect-ssh', async () => {
  if (sshConnection) {
    sshConnection.end();
    sshConnection = null;
    return { success: true };
  }
  return { success: false, message: '没有活动的连接' };
});

// 执行 SSH 命令
function executeSSHCommand(command) {
  return new Promise((resolve, reject) => {
    if (!sshConnection) {
      reject(new Error('没有活动的 SSH 连接'));
      return;
    }

    sshConnection.exec(command, (err, stream) => {
      if (err) {
        reject(err);
        return;
      }

      let output = '';
      let errorOutput = '';

      stream.on('close', (code, signal) => {
        if (code === 0) {
          resolve(output);
        } else {
          reject(new Error(errorOutput || `命令执行失败，退出码: ${code}`));
        }
      })
      .on('data', (data) => {
        output += data.toString();
      })
      .stderr.on('data', (data) => {
        errorOutput += data.toString();
      });
    });
  });
}

// 上传文件到设备
function uploadFile(localPath, remotePath) {
  return new Promise((resolve, reject) => {
    if (!sshConnection) {
      reject(new Error('没有活动的 SSH 连接'));
      return;
    }

    sshConnection.sftp((err, sftp) => {
      if (err) {
        reject(err);
        return;
      }

      sftp.fastPut(localPath, remotePath, (err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
        sftp.end();
      });
    });
  });
}

// 获取内置字体列表
ipcMain.handle('get-builtin-fonts', async () => {
  // 使用配置化的路径，支持环境变量或用户主目录
  const fontsDir = process.env.REMARKABLE_FONTS_DIR ||
                   path.join(require('os').homedir(), 'Downloads/popular-fonts-master');
  try {
    const files = await fs.readdir(fontsDir);
    const fonts = [];

    for (const file of files) {
      const filePath = path.join(fontsDir, file);
      const stat = await fs.stat(filePath);

      if (stat.isDirectory()) {
        const fontFiles = await fs.readdir(filePath);
        const ttfFiles = fontFiles.filter(f => f.endsWith('.ttf') || f.endsWith('.otf'));

        if (ttfFiles.length > 0) {
          fonts.push({
            name: file,
            path: filePath,
            files: ttfFiles.map(f => path.join(filePath, f))
          });
        }
      }
    }

    return fonts;
  } catch (error) {
    console.error('获取字体失败:', error);
    return [];
  }
});

// 安装字体到设备
ipcMain.handle('install-fonts', async (event, fontPaths) => {
  try {
    // reMarkable 使用 Qt 字体系统，字体应安装到 /usr/share/fonts/truetype
    await executeSSHCommand('mkdir -p /usr/share/fonts/truetype');

    // 上传每个字体文件
    for (const fontPath of fontPaths) {
      const fileName = path.basename(fontPath);
      const remotePath = `/usr/share/fonts/truetype/${fileName}`;

      await uploadFile(fontPath, remotePath);
      console.log(`已上传字体: ${fileName}`);
    }

    // 更新字体缓存 - reMarkable 使用 fontconfig
    try {
      await executeSSHCommand('fc-cache -fv');
    } catch (e) {
      console.log('fc-cache 命令不存在，尝试其他方法');
    }

    // 更新 Qt 字体数据库配置
    // reMarkable 的 Qt 应用需要感知新字体
    try {
      // 创建字体配置文件
      const fontConfig = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>/usr/share/fonts/truetype</dir>
  <cachedir>/var/cache/fontconfig</cachedir>
</fontconfig>`;

      // 安全地写入配置文件，避免命令注入
      const escapedConfig = fontConfig.replace(/'/g, "'\\'''");
      await executeSSHCommand(`printf '%s' '${escapedConfig}' > /etc/fonts/local.conf`);
    } catch (e) {
      console.log('更新字体配置失败:', e);
    }

    // 重启 xochitl（reMarkable 的主 UI 服务）使字体生效
    try {
      await executeSSHCommand('systemctl stop xochitl');
      await executeSSHCommand('sleep 2');
      await executeSSHCommand('systemctl start xochitl');
    } catch (e) {
      // 如果服务名不同，尝试其他方式
      console.log('xochitl 服务重启失败，尝试重启 rm2fb');
      try {
        await executeSSHCommand('systemctl restart rm2fb');
      } catch (e2) {
        console.log('服务重启失败');
      }
    }

    return { success: true, message: '字体安装成功，设备界面将重启以应用更改' };
  } catch (error) {
    return { success: false, message: `字体安装失败: ${error.message}` };
  }
});

// 选择自定义字体文件
ipcMain.handle('select-custom-fonts', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '字体文件', extensions: ['ttf', 'otf'] }
    ]
  });

  if (!result.canceled) {
    return result.filePaths;
  }
  return [];
});

// 选择壁纸图片
ipcMain.handle('select-wallpaper', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [
      { name: '图片文件', extensions: ['png', 'jpg', 'jpeg'] }
    ]
  });

  if (!result.canceled) {
    return result.filePaths[0];
  }
  return null;
});

// 设置壁纸
ipcMain.handle('set-wallpaper', async (event, imagePath) => {
  try {
    // 基于参考文章的方法实现
    // https://farnsworth.engineering/index.php/2023/12/28/custom-backgrounds-on-the-remarkable-2-tablet/

    // 1. 停止 xochitl 服务
    await executeSSHCommand('systemctl stop xochitl');

    // 2. 备份原始壁纸文件
    await executeSSHCommand('cp -n /usr/share/remarkable/suspended.png /usr/share/remarkable/suspended.png.backup 2>/dev/null || true');
    await executeSSHCommand('cp -n /usr/share/remarkable/poweroff.png /usr/share/remarkable/poweroff.png.backup 2>/dev/null || true');

    // 3. 上传新壁纸
    const tempRemotePath = '/tmp/custom_wallpaper.png';
    await uploadFile(imagePath, tempRemotePath);

    // 4. 转换图片格式并调整大小（reMarkable 2 分辨率: 1872x1404）
    await executeSSHCommand(`
      if command -v convert &> /dev/null; then
        convert ${tempRemotePath} -resize 1872x1404! -depth 8 -type Grayscale /usr/share/remarkable/suspended.png
        cp /usr/share/remarkable/suspended.png /usr/share/remarkable/poweroff.png
      else
        # 如果没有 ImageMagick，直接复制
        cp ${tempRemotePath} /usr/share/remarkable/suspended.png
        cp ${tempRemotePath} /usr/share/remarkable/poweroff.png
      fi
    `);

    // 5. 清理临时文件
    await executeSSHCommand(`rm -f ${tempRemotePath}`);

    // 6. 重启 xochitl 服务
    await executeSSHCommand('systemctl start xochitl');

    return { success: true, message: '壁纸设置成功' };
  } catch (error) {
    // 尝试恢复服务
    try {
      await executeSSHCommand('systemctl start xochitl');
    } catch (e) {
      console.error('恢复服务失败:', e);
    }

    return { success: false, message: `壁纸设置失败: ${error.message}` };
  }
});

// 恢复默认壁纸
ipcMain.handle('restore-default-wallpaper', async () => {
  try {
    await executeSSHCommand('systemctl stop xochitl');

    // 恢复备份
    await executeSSHCommand(`
      if [ -f /usr/share/remarkable/suspended.png.backup ]; then
        cp /usr/share/remarkable/suspended.png.backup /usr/share/remarkable/suspended.png
      fi
      if [ -f /usr/share/remarkable/poweroff.png.backup ]; then
        cp /usr/share/remarkable/poweroff.png.backup /usr/share/remarkable/poweroff.png
      fi
    `);

    await executeSSHCommand('systemctl start xochitl');

    return { success: true, message: '已恢复默认壁纸' };
  } catch (error) {
    return { success: false, message: `恢复失败: ${error.message}` };
  }
});