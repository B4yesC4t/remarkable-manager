const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs').promises;
const { Client } = require('ssh2');
const Jimp = require('jimp');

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
  // 使用应用内置的 fonts 目录
  const fontsDir = app.isPackaged
    ? path.join(process.resourcesPath, 'fonts')  // 打包后的路径
    : path.join(__dirname, 'fonts');  // 开发环境路径

  try {
    const files = await fs.readdir(fontsDir);
    const fonts = [];

    // 直接读取字体文件，不再查找子目录
    for (const file of files) {
      const filePath = path.join(fontsDir, file);
      const stat = await fs.stat(filePath);

      // 只处理字体文件，不处理目录
      if (!stat.isDirectory() &&
          (file.toLowerCase().endsWith('.ttf') ||
           file.toLowerCase().endsWith('.otf'))) {

        // 从文件名提取字体名称
        const fontName = file.replace(/\.(ttf|otf|TTF|OTF)$/i, '');

        // 查找是否已经有这个字体系列
        let fontFamily = fonts.find(f => {
          // 简单的字体家族判断，比如 "微软雅黑" 和 "微软雅黑粗体"
          const baseName = fontName.replace(/粗体|细体|斜体|Bold|Light|Italic/gi, '').trim();
          return f.name === baseName || fontName.startsWith(f.name);
        });

        if (fontFamily) {
          // 添加到现有字体家族
          fontFamily.files.push(filePath);
        } else {
          // 创建新的字体家族
          fonts.push({
            name: fontName,
            path: fontsDir,
            files: [filePath]
          });
        }
      }
    }

    console.log('[内置字体] 找到字体数量:', fonts.length);
    return fonts;
  } catch (error) {
    console.error('获取内置字体失败:', error);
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

// 验证壁纸文件函数
async function verifyWallpaperFiles() {
  try {
    const result = await executeSSHCommand(`
      if [ -f /usr/share/remarkable/suspended.png ] && [ -f /usr/share/remarkable/poweroff.png ]; then
        suspended_size=$(stat -c%s /usr/share/remarkable/suspended.png)
        poweroff_size=$(stat -c%s /usr/share/remarkable/poweroff.png)
        echo "EXISTS|$suspended_size|$poweroff_size"
      else
        echo "MISSING"
      fi
    `);

    if (result.trim().startsWith('EXISTS')) {
      const [, suspendedSize, poweroffSize] = result.trim().split('|');
      console.log(`[壁纸验证] 文件存在 - suspended: ${suspendedSize} bytes, poweroff: ${poweroffSize} bytes`);
      return true;
    }
    return false;
  } catch (e) {
    console.error('[壁纸验证] 验证失败:', e.message);
    return false;
  }
}

// 设置壁纸
ipcMain.handle('set-wallpaper', async (event, imagePath, deviceType = 'rm2', cropParams = null) => {
  try {
    // 基于参考文章的方法实现
    // https://farnsworth.engineering/index.php/2023/12/28/custom-backgrounds-on-the-remarkable-2-tablet/

    console.log('[壁纸设置] 开始设置壁纸...');
    console.log('[壁纸设置] 原始图片路径:', imagePath);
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

    // 4. 使用 Jimp 在本地处理图片
    console.log('[壁纸设置] 开始在本地处理图片...');

    // 创建临时文件路径
    const tempDir = app.getPath('temp');
    const processedImagePath = path.join(tempDir, `wallpaper_${Date.now()}.png`);

    try {
      // 读取原始图片
      const image = await Jimp.read(imagePath);

      // 打印原始图片信息
      console.log(`[壁纸设置] 原始图片尺寸: ${image.bitmap.width}x${image.bitmap.height}`);

      // 如果有裁剪参数，先进行裁剪
      if (cropParams && cropParams.width > 0 && cropParams.height > 0) {
        console.log(`[壁纸设置] 应用裁剪: x=${cropParams.x}, y=${cropParams.y}, width=${cropParams.width}, height=${cropParams.height}`);

        // 确保裁剪参数在图片范围内
        const cropX = Math.max(0, Math.min(cropParams.x, image.bitmap.width));
        const cropY = Math.max(0, Math.min(cropParams.y, image.bitmap.height));
        const cropWidth = Math.min(cropParams.width, image.bitmap.width - cropX);
        const cropHeight = Math.min(cropParams.height, image.bitmap.height - cropY);

        console.log(`[壁纸设置] 调整后的裁剪参数: x=${cropX}, y=${cropY}, width=${cropWidth}, height=${cropHeight}`);

        // 执行裁剪
        image.crop(cropX, cropY, cropWidth, cropHeight);

        console.log(`[壁纸设置] 裁剪后尺寸: ${image.bitmap.width}x${image.bitmap.height}`);
      }

      // 调整图片大小到设备分辨率
      console.log(`[壁纸设置] 调整图片到设备分辨率: ${resolution.width}x${resolution.height}`);

      // 使用 RESIZE_BEZIER 以获得更好的质量
      // cover 方法会裁剪图片以填充整个目标尺寸，确保没有留白
      image.cover(resolution.width, resolution.height, Jimp.HORIZONTAL_ALIGN_CENTER | Jimp.VERTICAL_ALIGN_MIDDLE);

      // 保持彩色，不再转换为灰度图
      // 注：虽然设备是电子墨水屏，但仍然可以显示彩色图片（会自动转换显示）
      console.log('[壁纸设置] 保持彩色图片...');

      // 保存处理后的图片
      await image.writeAsync(processedImagePath);

      // 验证处理后的图片
      const processedImage = await Jimp.read(processedImagePath);
      console.log(`[壁纸设置] 处理后最终尺寸: ${processedImage.bitmap.width}x${processedImage.bitmap.height}`);

      if (processedImage.bitmap.width !== resolution.width || processedImage.bitmap.height !== resolution.height) {
        console.warn(`[壁纸设置] 警告：处理后的图片尺寸不匹配！期望: ${resolution.width}x${resolution.height}, 实际: ${processedImage.bitmap.width}x${processedImage.bitmap.height}`);
      }
    } catch (imageError) {
      console.error('[壁纸设置] 图片处理失败:', imageError);
      throw new Error(`图片处理失败: ${imageError.message}`);
    }

    // 5. 上传处理后的壁纸到设备
    console.log('[壁纸设置] 上传处理后的壁纸文件...');
    const tempRemotePath = '/tmp/custom_wallpaper.png';
    await uploadFile(processedImagePath, tempRemotePath);
    console.log('[壁纸设置] 壁纸文件已上传');

    // 清理本地临时文件
    try {
      await fs.unlink(processedImagePath);
      console.log('[壁纸设置] 本地临时文件已清理');
    } catch (e) {
      console.log('[壁纸设置] 清理本地临时文件失败:', e.message);
    }

    // 6. 设置壁纸文件到设备
    console.log('[壁纸设置] 设置壁纸文件...');
    try {
      // 清理旧的壁纸文件（包括可能的缓存）
      console.log('[壁纸设置] 清理旧壁纸文件...');
      await executeSSHCommand(`
        # 删除当前壁纸文件
        rm -f /usr/share/remarkable/suspended.png
        rm -f /usr/share/remarkable/poweroff.png

        # 清理可能的缓存文件
        rm -f /home/root/.cache/remarkable/xochitl/suspended.png 2>/dev/null || true
        rm -f /home/root/.cache/remarkable/xochitl/poweroff.png 2>/dev/null || true
      `);

      // 复制处理后的文件到目标位置（图片已经在本地处理为正确的尺寸和格式）
      console.log('[壁纸设置] 复制壁纸文件到目标位置...');
      await executeSSHCommand(`
        cp -f ${tempRemotePath} /usr/share/remarkable/suspended.png
        cp -f ${tempRemotePath} /usr/share/remarkable/poweroff.png
      `);

      // 设置文件权限
      await executeSSHCommand(`
        chmod 644 /usr/share/remarkable/suspended.png
        chmod 644 /usr/share/remarkable/poweroff.png

        # 确保文件所有者正确
        chown root:root /usr/share/remarkable/suspended.png
        chown root:root /usr/share/remarkable/poweroff.png
      `);
      console.log('[壁纸设置] 壁纸文件已设置');

      // 强制同步文件系统，确保更改写入磁盘
      await executeSSHCommand('sync');

      // 验证文件是否成功设置
      const filesVerified = await verifyWallpaperFiles();
      if (!filesVerified) {
        throw new Error('壁纸文件设置后验证失败');
      }
    } catch (e) {
      throw new Error(`设置壁纸文件失败: ${e.message}`);
    }

    // 7. 清理设备上的临时文件
    console.log('[壁纸设置] 清理设备上的临时文件...');
    try {
      await executeSSHCommand(`rm -f ${tempRemotePath}`);
    } catch (e) {
      console.log('[壁纸设置] 清理临时文件时出现警告:', e.message);
    }

    // 8. 重新挂载为只读模式
    console.log('[壁纸设置] 恢复文件系统为只读模式...');
    try {
      await executeSSHCommand('mount -o remount,ro / 2>/dev/null || true');
      console.log('[壁纸设置] 文件系统已恢复为只读模式');
    } catch (e) {
      console.log('[壁纸设置] 恢复只读模式时出现警告:', e.message);
    }

    // 9. 重启 xochitl 服务
    console.log('[壁纸设置] 重启 xochitl 服务...');
    try {
      // 完全重启服务，确保新壁纸生效
      await executeSSHCommand('systemctl restart xochitl');
      console.log('[壁纸设置] 服务已重启');

      // 等待服务启动
      await new Promise(resolve => setTimeout(resolve, 2000));

      // 验证服务状态
      const serviceStatus = await executeSSHCommand('systemctl is-active xochitl');
      if (serviceStatus.trim() === 'active') {
        console.log('[壁纸设置] xochitl 服务运行正常');
      } else {
        console.log('[壁纸设置] xochitl 服务状态:', serviceStatus.trim());
      }
    } catch (e) {
      console.log('[壁纸设置] 重启服务时出现警告:', e.message);
    }

    console.log('[壁纸设置] 壁纸设置完成！');
    return {
      success: true,
      message: '壁纸设置成功！\n\n设备界面正在重启以应用新壁纸。\n如果几秒后壁纸仍未更新，请尝试：\n1. 手动重启设备\n2. 或锁屏后解锁查看效果'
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

    // 3. 清理缓存并恢复备份
    console.log('[壁纸恢复] 清理缓存并恢复备份文件...');
    try {
      // 先清理可能的缓存文件
      await executeSSHCommand(`
        # 清理缓存文件
        rm -f /home/root/.cache/remarkable/xochitl/suspended.png 2>/dev/null || true
        rm -f /home/root/.cache/remarkable/xochitl/poweroff.png 2>/dev/null || true
      `);

      const restoreResult = await executeSSHCommand(`
        restored=false
        if [ -f /usr/share/remarkable/suspended.png.backup ]; then
          rm -f /usr/share/remarkable/suspended.png
          cp -f /usr/share/remarkable/suspended.png.backup /usr/share/remarkable/suspended.png
          chmod 644 /usr/share/remarkable/suspended.png
          chown root:root /usr/share/remarkable/suspended.png
          restored=true
        fi
        if [ -f /usr/share/remarkable/poweroff.png.backup ]; then
          rm -f /usr/share/remarkable/poweroff.png
          cp -f /usr/share/remarkable/poweroff.png.backup /usr/share/remarkable/poweroff.png
          chmod 644 /usr/share/remarkable/poweroff.png
          chown root:root /usr/share/remarkable/poweroff.png
          restored=true
        fi
        if [ "$restored" = "true" ]; then
          # 强制同步文件系统
          sync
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
      // 完全重启服务，确保默认壁纸生效
      await executeSSHCommand('systemctl restart xochitl');
      console.log('[壁纸恢复] 服务已重启');

      // 等待服务启动
      await new Promise(resolve => setTimeout(resolve, 2000));

      // 验证服务状态
      const serviceStatus = await executeSSHCommand('systemctl is-active xochitl');
      if (serviceStatus.trim() === 'active') {
        console.log('[壁纸恢复] xochitl 服务运行正常');
      } else {
        console.log('[壁纸恢复] xochitl 服务状态:', serviceStatus.trim());
      }
    } catch (e) {
      console.log('[壁纸恢复] 重启服务时出现警告:', e.message);
    }

    console.log('[壁纸恢复] 默认壁纸恢复完成！');
    return {
      success: true,
      message: '已恢复默认壁纸！\n\n设备界面正在重启以应用默认壁纸。'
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