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
    // 如果已有连接，先断开
    if (sshConnection) {
      try {
        sshConnection.end();
        sshConnection = null;
      } catch (e) {
        console.log('断开旧连接时出错:', e);
      }
    }

    const conn = new Client();
    let isResolved = false;

    // 设置超时定时器
    const timeoutTimer = setTimeout(() => {
      if (!isResolved) {
        isResolved = true;
        console.error('[SSH] 连接超时 (30秒)');
        conn.end();
        resolve({ success: false, message: '连接超时，请检查网络和设备是否可达' });
      }
    }, 30000); // 30秒超时

    conn.on('ready', () => {
      if (!isResolved) {
        isResolved = true;
        clearTimeout(timeoutTimer);
        sshConnection = conn;
        console.log('[SSH] 连接成功');
        resolve({ success: true, message: '连接成功' });
      }
    })
    .on('error', (err) => {
      if (!isResolved) {
        isResolved = true;
        clearTimeout(timeoutTimer);
        console.error('[SSH] 连接错误:', err.message);
        console.error('[SSH] 错误代码:', err.code);
        console.error('[SSH] 错误详情:', err);

        let errorMessage = '连接失败';
        if (err.code === 'ENOTFOUND') {
          errorMessage = `无法解析主机地址: ${ip}`;
        } else if (err.code === 'ECONNREFUSED') {
          errorMessage = `连接被拒绝，请确认设备IP地址和SSH服务是否开启`;
        } else if (err.code === 'ETIMEDOUT' || err.code === 'ECONNABORTED') {
          errorMessage = `连接超时，请检查网络连接`;
        } else if (err.code === 'EHOSTUNREACH' || err.code === 'ENETUNREACH') {
          errorMessage = `无法连接到设备 ${ip}，请检查：\n1. 设备是否开机\n2. IP地址是否正确\n3. 设备和电脑是否在同一网络\n4. 防火墙是否阻止了连接`;
        } else if (err.level === 'client-authentication') {
          errorMessage = `认证失败，请检查用户名和密码是否正确`;
        } else {
          errorMessage = `连接失败: ${err.message || err.code || '未知错误'}`;
        }

        resolve({ success: false, message: errorMessage });
      }
    })
    .on('timeout', () => {
      if (!isResolved) {
        isResolved = true;
        clearTimeout(timeoutTimer);
        console.error('[SSH] 连接握手超时');
        resolve({ success: false, message: '连接握手超时，设备响应太慢' });
      }
    })
    .on('close', () => {
      if (!isResolved) {
        isResolved = true;
        clearTimeout(timeoutTimer);
        console.log('[SSH] 连接已关闭');
        resolve({ success: false, message: '连接已关闭' });
      }
    });

    console.log('[SSH] 正在连接到:', { host: ip, port: 22, username: username || 'root' });

    // 开始连接
    try {
      conn.connect({
        host: ip,
        port: 22,
        username: username || 'root',
        password: password,
        readyTimeout: 20000, // 20秒握手超时
        keepaliveInterval: 5000, // 每5秒发送keepalive
        keepaliveCountMax: 3, // 最多3次keepalive失败
        // 不指定算法，让 SSH2 库自动协商
        debug: process.env.SSH_DEBUG === 'true' ? (info) => {
          if (info.includes('error') || info.includes('Error')) {
            console.error('[SSH Debug]', info);
          } else {
            console.log('[SSH Debug]', info);
          }
        } : undefined
      });
    } catch (err) {
      if (!isResolved) {
        isResolved = true;
        clearTimeout(timeoutTimer);
        console.error('[SSH] 连接初始化失败:', err);
        resolve({ success: false, message: `连接初始化失败: ${err.message}` });
      }
    }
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

// 测试网络连接（ping测试）
ipcMain.handle('test-network', async (event, ip) => {
  const { exec } = require('child_process');
  return new Promise((resolve) => {
    // 使用系统ping命令测试连通性
    const isWindows = process.platform === 'win32';
    const pingCommand = isWindows ? `ping -n 1 -w 1000 ${ip}` : `ping -c 1 -W 1 ${ip}`;

    exec(pingCommand, (error, stdout, stderr) => {
      if (error) {
        console.log('[Network Test] Ping failed:', error.message);
        resolve({
          success: false,
          reachable: false,
          message: `设备 ${ip} 不可达，请检查：\n1. 设备是否开机\n2. IP地址是否正确\n3. 设备和电脑是否在同一网络`
        });
      } else {
        console.log('[Network Test] Ping successful');
        resolve({
          success: true,
          reachable: true,
          message: `设备 ${ip} 网络可达`
        });
      }
    });
  });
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
    // reMarkable 文件系统是只读的，需要先重新挂载为读写模式
    console.log('[字体安装] 正在重新挂载文件系统为读写模式...');
    try {
      await executeSSHCommand('mount -o remount,rw /');
      console.log('[字体安装] 文件系统已设置为读写模式');
    } catch (e) {
      console.error('[字体安装] 重新挂载文件系统失败:', e.message);
      // 尝试继续，可能文件系统已经是读写模式
    }

    // reMarkable 字体应安装到 /usr/share/fonts/ttf
    const fontsDir = '/usr/share/fonts/ttf';
    console.log(`[字体安装] 确保字体目录存在: ${fontsDir}`);

    // 检查目录是否存在，不存在则创建
    try {
      await executeSSHCommand(`[ -d ${fontsDir} ] || mkdir -p ${fontsDir}`);
    } catch (e) {
      console.error('[字体安装] 创建字体目录失败:', e.message);
      throw new Error('无法创建字体目录，请确认设备文件系统可写');
    }

    // 上传每个字体文件
    const uploadedFonts = [];
    for (const fontPath of fontPaths) {
      const fileName = path.basename(fontPath);
      const remotePath = `${fontsDir}/${fileName}`;

      console.log(`[字体安装] 正在上传字体: ${fileName}`);
      try {
        await uploadFile(fontPath, remotePath);
        uploadedFonts.push(fileName);
        console.log(`[字体安装] 成功上传字体: ${fileName}`);
      } catch (e) {
        console.error(`[字体安装] 上传字体失败 ${fileName}:`, e.message);
        // 继续上传其他字体
      }
    }

    if (uploadedFonts.length === 0) {
      throw new Error('没有成功上传任何字体文件');
    }

    // 设置字体文件权限
    try {
      await executeSSHCommand(`chmod 644 ${fontsDir}/*.ttf ${fontsDir}/*.otf 2>/dev/null || true`);
      console.log('[字体安装] 已设置字体文件权限');
    } catch (e) {
      console.log('[字体安装] 设置权限时出现警告:', e.message);
    }

    // 尝试更新字体缓存
    try {
      await executeSSHCommand('fc-cache -fv 2>/dev/null');
      console.log('[字体安装] 字体缓存已更新');
    } catch (e) {
      console.log('[字体安装] fc-cache 命令不可用（这是正常的）');
    }

    // 尝试更新字体配置
    try {
      const fontConfig = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>/usr/share/fonts/ttf</dir>
  <cachedir>/var/cache/fontconfig</cachedir>
</fontconfig>`;

      // 安全地写入配置文件
      const escapedConfig = fontConfig.replace(/'/g, "'\\'''");
      await executeSSHCommand(`printf '%s' '${escapedConfig}' > /etc/fonts/local.conf 2>/dev/null || true`);
      console.log('[字体安装] 字体配置已更新');
    } catch (e) {
      console.log('[字体安装] 更新字体配置时出现警告:', e.message);
    }

    // 重新挂载为只读模式（保护文件系统）
    try {
      await executeSSHCommand('mount -o remount,ro / 2>/dev/null || true');
      console.log('[字体安装] 文件系统已恢复为只读模式');
    } catch (e) {
      console.log('[字体安装] 恢复只读模式时出现警告:', e.message);
    }

    // 返回成功消息，提醒用户手动重启设备
    const successMessage = uploadedFonts.length === fontPaths.length
      ? `成功安装 ${uploadedFonts.length} 个字体文件\n\n请手动重启您的 reMarkable 设备以应用新字体：\n1. 长按电源键\n2. 选择"重新启动"\n3. 等待设备重启完成`
      : `成功安装 ${uploadedFonts.length}/${fontPaths.length} 个字体文件\n\n请手动重启您的 reMarkable 设备以应用新字体：\n1. 长按电源键\n2. 选择"重新启动"\n3. 等待设备重启完成`;

    return { success: true, message: successMessage };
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
ipcMain.handle('set-wallpaper', async (event, imagePath, deviceType = 'rm2', cropParams = null) => {
  try {
    // 基于参考文章的方法实现
    // https://farnsworth.engineering/index.php/2023/12/28/custom-backgrounds-on-the-remarkable-2-tablet/

    console.log('[壁纸设置] 开始设置壁纸...');
    console.log('[壁纸设置] 设备类型:', deviceType);
    console.log('[壁纸设置] 裁剪参数:', cropParams);

    // 根据设备类型获取分辨率
    const deviceResolutions = {
      'rm2': { width: 1870, height: 2460, name: 'reMarkable 2' },
      'rmp': { width: 1620, height: 2160, name: 'reMarkable Paper Pro' },
      'rmpm': { width: 954, height: 1696, name: 'reMarkable Paper Pro Move' }
    };

    const resolution = deviceResolutions[deviceType] || deviceResolutions['rm2'];
    console.log(`[壁纸设置] 使用分辨率: ${resolution.width}x${resolution.height} (${resolution.name})`);

    // 1. 重新挂载文件系统为读写模式
    console.log('[壁纸设置] 正在重新挂载文件系统为读写模式...');
    try {
      await executeSSHCommand('mount -o remount,rw /');
      console.log('[壁纸设置] 文件系统已设置为读写模式');
    } catch (e) {
      console.error('[壁纸设置] 重新挂载文件系统失败:', e.message);
      // 尝试继续，可能文件系统已经是读写模式
    }

    // 2. 停止 xochitl 服务
    console.log('[壁纸设置] 停止 xochitl 服务...');
    try {
      await executeSSHCommand('systemctl stop xochitl');
    } catch (e) {
      console.log('[壁纸设置] 停止服务时出现警告:', e.message);
    }

    // 3. 备份原始壁纸文件（只在第一次备份）
    console.log('[壁纸设置] 检查并创建备份...');
    try {
      // 检查备份文件是否存在
      await executeSSHCommand(`
        if [ ! -f /usr/share/remarkable/suspended.png.backup ]; then
          cp /usr/share/remarkable/suspended.png /usr/share/remarkable/suspended.png.backup
        fi
        if [ ! -f /usr/share/remarkable/poweroff.png.backup ]; then
          cp /usr/share/remarkable/poweroff.png /usr/share/remarkable/poweroff.png.backup
        fi
      `);
      console.log('[壁纸设置] 备份文件已准备');
    } catch (e) {
      console.log('[壁纸设置] 备份时出现警告:', e.message);
    }

    // 4. 上传新壁纸到临时目录
    console.log('[壁纸设置] 上传新壁纸文件...');
    const tempRemotePath = '/tmp/custom_wallpaper.png';
    await uploadFile(imagePath, tempRemotePath);
    console.log('[壁纸设置] 壁纸文件已上传');

    // 5. 转换图片格式并调整大小
    console.log('[壁纸设置] 处理并设置壁纸...');
    try {
      // 先删除旧文件，避免 "File exists" 错误
      await executeSSHCommand(`
        rm -f /usr/share/remarkable/suspended.png
        rm -f /usr/share/remarkable/poweroff.png
      `);

      // 检查 ImageMagick 是否可用
      const hasImageMagick = await executeSSHCommand('command -v convert && echo "yes" || echo "no"');

      if (hasImageMagick.trim().endsWith('yes')) {
        console.log(`[壁纸设置] 使用 ImageMagick 转换图片为 ${resolution.width}x${resolution.height}...`);

        // 构建 ImageMagick 命令
        let convertCommand;
        if (cropParams && cropParams.width > 0 && cropParams.height > 0) {
          // 如果有裁剪参数，先裁剪再调整大小
          console.log(`[壁纸设置] 应用裁剪: ${cropParams.width}x${cropParams.height}+${cropParams.x}+${cropParams.y}`);
          // +repage 重置虚拟画布，确保裁剪后的图片坐标正确
          convertCommand = `convert ${tempRemotePath} -crop ${cropParams.width}x${cropParams.height}+${cropParams.x}+${cropParams.y} +repage -resize ${resolution.width}x${resolution.height}! -depth 8 -type Grayscale /usr/share/remarkable/suspended.png`;
        } else {
          // 没有裁剪参数，直接调整大小
          convertCommand = `convert ${tempRemotePath} -resize ${resolution.width}x${resolution.height}! -depth 8 -type Grayscale /usr/share/remarkable/suspended.png`;
        }

        await executeSSHCommand(convertCommand);
        await executeSSHCommand(`cp -f /usr/share/remarkable/suspended.png /usr/share/remarkable/poweroff.png`);
      } else {
        console.log('[壁纸设置] ImageMagick 不可用，直接复制文件...');
        console.log('[壁纸设置] 注意：图片未调整分辨率，可能显示效果不佳');
        // 直接复制文件
        await executeSSHCommand(`
          cp -f ${tempRemotePath} /usr/share/remarkable/suspended.png
          cp -f ${tempRemotePath} /usr/share/remarkable/poweroff.png
        `);
      }

      // 设置文件权限
      await executeSSHCommand(`
        chmod 644 /usr/share/remarkable/suspended.png
        chmod 644 /usr/share/remarkable/poweroff.png
      `);
      console.log('[壁纸设置] 壁纸文件已设置');
    } catch (e) {
      throw new Error(`设置壁纸文件失败: ${e.message}`);
    }

    // 6. 清理临时文件
    console.log('[壁纸设置] 清理临时文件...');
    try {
      await executeSSHCommand(`rm -f ${tempRemotePath}`);
    } catch (e) {
      console.log('[壁纸设置] 清理临时文件时出现警告:', e.message);
    }

    // 7. 重新挂载为只读模式
    console.log('[壁纸设置] 恢复文件系统为只读模式...');
    try {
      await executeSSHCommand('mount -o remount,ro / 2>/dev/null || true');
      console.log('[壁纸设置] 文件系统已恢复为只读模式');
    } catch (e) {
      console.log('[壁纸设置] 恢复只读模式时出现警告:', e.message);
    }

    // 8. 重启 xochitl 服务
    console.log('[壁纸设置] 重启 xochitl 服务...');
    try {
      await executeSSHCommand('systemctl start xochitl');
      console.log('[壁纸设置] 服务已重启');
    } catch (e) {
      console.log('[壁纸设置] 重启服务时出现警告:', e.message);
    }

    console.log('[壁纸设置] 壁纸设置完成！');
    return {
      success: true,
      message: '壁纸设置成功！\n\n设备界面将自动重启以应用新壁纸。\n如果壁纸未更新，请手动重启设备。'
    };
  } catch (error) {
    console.error('[壁纸设置] 设置失败:', error.message);

    // 尝试恢复
    try {
      // 恢复只读模式
      await executeSSHCommand('mount -o remount,ro / 2>/dev/null || true');
      // 重启服务
      await executeSSHCommand('systemctl start xochitl 2>/dev/null || true');
    } catch (e) {
      console.error('[壁纸设置] 恢复时出错:', e.message);
    }

    return { success: false, message: `壁纸设置失败: ${error.message}` };
  }
});

// 恢复默认壁纸
ipcMain.handle('restore-default-wallpaper', async () => {
  try {
    console.log('[壁纸恢复] 开始恢复默认壁纸...');

    // 1. 重新挂载文件系统为读写模式
    console.log('[壁纸恢复] 正在重新挂载文件系统为读写模式...');
    try {
      await executeSSHCommand('mount -o remount,rw /');
      console.log('[壁纸恢复] 文件系统已设置为读写模式');
    } catch (e) {
      console.error('[壁纸恢复] 重新挂载文件系统失败:', e.message);
    }

    // 2. 停止 xochitl 服务
    console.log('[壁纸恢复] 停止 xochitl 服务...');
    try {
      await executeSSHCommand('systemctl stop xochitl');
    } catch (e) {
      console.log('[壁纸恢复] 停止服务时出现警告:', e.message);
    }

    // 3. 恢复备份
    console.log('[壁纸恢复] 恢复备份文件...');
    try {
      const restoreResult = await executeSSHCommand(`
        restored=false
        if [ -f /usr/share/remarkable/suspended.png.backup ]; then
          rm -f /usr/share/remarkable/suspended.png
          cp -f /usr/share/remarkable/suspended.png.backup /usr/share/remarkable/suspended.png
          chmod 644 /usr/share/remarkable/suspended.png
          restored=true
        fi
        if [ -f /usr/share/remarkable/poweroff.png.backup ]; then
          rm -f /usr/share/remarkable/poweroff.png
          cp -f /usr/share/remarkable/poweroff.png.backup /usr/share/remarkable/poweroff.png
          chmod 644 /usr/share/remarkable/poweroff.png
          restored=true
        fi
        if [ "$restored" = "true" ]; then
          echo "RESTORED"
        else
          echo "NO_BACKUP"
        fi
      `);

      if (restoreResult.trim() === 'NO_BACKUP') {
        throw new Error('没有找到备份文件，无法恢复默认壁纸');
      }
      console.log('[壁纸恢复] 备份文件已恢复');
    } catch (e) {
      throw new Error(`恢复备份失败: ${e.message}`);
    }

    // 4. 重新挂载为只读模式
    console.log('[壁纸恢复] 恢复文件系统为只读模式...');
    try {
      await executeSSHCommand('mount -o remount,ro / 2>/dev/null || true');
      console.log('[壁纸恢复] 文件系统已恢复为只读模式');
    } catch (e) {
      console.log('[壁纸恢复] 恢复只读模式时出现警告:', e.message);
    }

    // 5. 重启 xochitl 服务
    console.log('[壁纸恢复] 重启 xochitl 服务...');
    try {
      await executeSSHCommand('systemctl start xochitl');
      console.log('[壁纸恢复] 服务已重启');
    } catch (e) {
      console.log('[壁纸恢复] 重启服务时出现警告:', e.message);
    }

    console.log('[壁纸恢复] 默认壁纸恢复完成！');
    return {
      success: true,
      message: '已恢复默认壁纸！\n\n设备界面将自动重启以应用默认壁纸。'
    };
  } catch (error) {
    console.error('[壁纸恢复] 恢复失败:', error.message);

    // 尝试恢复
    try {
      // 恢复只读模式
      await executeSSHCommand('mount -o remount,ro / 2>/dev/null || true');
      // 重启服务
      await executeSSHCommand('systemctl start xochitl 2>/dev/null || true');
    } catch (e) {
      console.error('[壁纸恢复] 恢复时出错:', e.message);
    }

    return { success: false, message: `恢复失败: ${error.message}` };
  }
});