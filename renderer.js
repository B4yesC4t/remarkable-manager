// 使用预加载脚本暴露的安全 API
// window.electronAPI 由 preload.js 通过 contextBridge 提供

// 确保 DOM 加载完成后再初始化
document.addEventListener('DOMContentLoaded', () => {
  console.log('[DEBUG] DOM Content Loaded');
  initializeApp();
});

function initializeApp() {
  console.log('[DEBUG] Initializing application...');

  // 页面元素
  const connectionPage = document.getElementById('connectionPage');
  const mainPage = document.getElementById('mainPage');
  const connectBtn = document.getElementById('connectBtn');
  const disconnectBtn = document.getElementById('disconnectBtn');
  const connectionStatus = document.getElementById('connectionStatus');

  // 字体相关元素
  const builtinFontsList = document.getElementById('builtinFontsList');
  const selectCustomFontsBtn = document.getElementById('selectCustomFontsBtn');
  const customFontsList = document.getElementById('customFontsList');
  const installFontsBtn = document.getElementById('installFontsBtn');
  const fontStatus = document.getElementById('fontStatus');

  // 壁纸相关元素
  const selectWallpaperBtn = document.getElementById('selectWallpaperBtn');
  const setWallpaperBtn = document.getElementById('setWallpaperBtn');
  const restoreDefaultBtn = document.getElementById('restoreDefaultBtn');
  const wallpaperPreview = document.getElementById('wallpaperPreview');
  const wallpaperStatus = document.getElementById('wallpaperStatus');

  // 标签页切换
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabContents = document.querySelectorAll('.tab-content');

  // 存储选中的字体
  let selectedFonts = new Set();
  let customFonts = [];
  let selectedWallpaper = null;

  // 检查所有必要的元素是否存在
  console.log('[DEBUG] Element check:', {
    connectionPage: !!connectionPage,
    mainPage: !!mainPage,
    connectBtn: !!connectBtn,
    disconnectBtn: !!disconnectBtn,
    connectionStatus: !!connectionStatus,
    tabBtns: tabBtns.length,
    tabContents: tabContents.length
  });

  // 显示状态消息
  function showStatus(element, message, type = 'info') {
    console.log(`[DEBUG] Showing status: ${type} - ${message}`);
    if (!element) {
      console.error('[ERROR] Status element is null');
      return;
    }
    element.textContent = message;
    element.className = `status-message show ${type}`;

    if (type !== 'error') {
      setTimeout(() => {
        element.classList.remove('show');
      }, 3000);
    }
  }

  // 连接设备
  if (connectBtn) {
    connectBtn.addEventListener('click', async () => {
      console.log('[DEBUG] Connect button clicked');
      const ip = document.getElementById('deviceIp').value.trim();
      const username = document.getElementById('username').value.trim() || 'root';
      const password = document.getElementById('password').value.trim();

      console.log('[DEBUG] Connection parameters:', { ip, username, passwordLength: password.length });

      if (!ip || !password) {
        console.log('[DEBUG] Missing IP or password');
        showStatus(connectionStatus, '请填写 IP 地址和密码', 'error');
        return;
      }

      connectBtn.disabled = true;
      connectBtn.innerHTML = '连接中<span class="loading"></span>';
      showStatus(connectionStatus, '正在连接设备...', 'info');

      let result;  // 在 try 块外声明 result
      try {
        console.log('[DEBUG] Calling electronAPI.connectSSH...');
        result = await window.electronAPI.connectSSH({ ip, username, password });
        console.log('[DEBUG] SSH connection result:', result);

        if (result && result.success) {
          showStatus(connectionStatus, '连接成功！', 'success');
          setTimeout(() => {
            connectionPage.classList.remove('active');
            mainPage.classList.add('active');
            loadBuiltinFonts();
          }, 1000);
        } else if (result && !result.success) {
          // 连接失败，显示详细错误信息
          console.error('[ERROR] SSH connection failed:', result.message);
          connectBtn.disabled = false;
          connectBtn.innerHTML = '连接设备';

          // 如果是网络不可达错误，执行网络测试
          if (result.message && (result.message.includes('无法连接到设备') ||
              result.message.includes('EHOSTUNREACH') ||
              result.message.includes('ENETUNREACH'))) {
            console.log('[DEBUG] 执行网络诊断...');
            showStatus(connectionStatus, '正在诊断网络连接...', 'info');

            // 执行ping测试
            try {
              const pingResult = await window.electronAPI.testNetwork(ip);
              console.log('[DEBUG] Network test result:', pingResult);

              if (!pingResult.reachable) {
                // 网络不通，显示诊断结果
                connectionStatus.innerHTML = `
                  <div style="margin-bottom: 10px;"><strong>❌ 网络连接失败</strong></div>
                  <div style="margin: 5px 0;">设备 ${ip} 无法访问</div>
                  <div style="margin: 5px 0; font-size: 0.9em;">可能的原因：</div>
                  <div style="margin: 2px 0; margin-left: 10px; font-size: 0.85em;">• 设备未开机或IP地址错误</div>
                  <div style="margin: 2px 0; margin-left: 10px; font-size: 0.85em;">• 设备和电脑不在同一网络</div>
                  <div style="margin: 2px 0; margin-left: 10px; font-size: 0.85em;">• 防火墙阻止了连接</div>
                  <div style="margin-top: 10px; font-size: 0.9em;">💡 提示：请确认能在终端中 ping ${ip}</div>
                `;
                connectionStatus.className = 'status-message show error';
              } else {
                // 网络通但SSH连接失败
                connectionStatus.innerHTML = `
                  <div style="margin-bottom: 10px;"><strong>⚠️ 网络正常但SSH连接失败</strong></div>
                  <div style="margin: 5px 0;">设备 ${ip} 可达但无法建立SSH连接</div>
                  <div style="margin: 5px 0; font-size: 0.9em;">可能的原因：</div>
                  <div style="margin: 2px 0; margin-left: 10px; font-size: 0.85em;">• SSH服务未启动</div>
                  <div style="margin: 2px 0; margin-left: 10px; font-size: 0.85em;">• 用户名或密码错误</div>
                  <div style="margin: 2px 0; margin-left: 10px; font-size: 0.85em;">• SSH端口(22)被防火墙阻止</div>
                  <div style="margin-top: 10px; font-size: 0.9em;">💡 提示：请尝试在终端中执行 ssh ${username}@${ip}</div>
                `;
                connectionStatus.className = 'status-message show error';
              }
            } catch (error) {
              console.error('[ERROR] Network test failed:', error);
              // 如果网络测试也失败了，显示原始错误
              showStatus(connectionStatus, result.message, 'error');
            }
          } else {
            // 显示错误信息，对于多行错误使用换行
            const errorMessage = result.message || '连接失败，请检查网络和设备';
            if (errorMessage.includes('\n')) {
              // 如果有多行，创建一个更详细的错误显示
              connectionStatus.innerHTML = errorMessage.split('\n').map(line =>
                `<div style="margin: 2px 0;">${line}</div>`
              ).join('');
              connectionStatus.className = 'status-message show error';
            } else {
              showStatus(connectionStatus, errorMessage, 'error');
            }
          }

          // 错误信息不自动隐藏，让用户有时间阅读
          return;
        } else {
          // 未预期的响应格式
          console.error('[ERROR] Unexpected response format:', result);
          showStatus(connectionStatus, '连接失败：未知响应格式', 'error');
        }
      } catch (error) {
        console.error('[ERROR] Connection exception:', error);
        connectBtn.disabled = false;
        connectBtn.innerHTML = '连接设备';
        showStatus(connectionStatus, `连接异常: ${error.message || '未知错误'}`, 'error');
        return;
      }

      // 只有在成功的情况下才在这里重置按钮
      if (result && result.success) {
        connectBtn.disabled = false;
        connectBtn.innerHTML = '连接设备';
      }
    });
  } else {
    console.error('[ERROR] Connect button not found');
  }

  // 断开连接
  if (disconnectBtn) {
    disconnectBtn.addEventListener('click', async () => {
      console.log('[DEBUG] Disconnect button clicked');
      const result = await window.electronAPI.disconnectSSH();
      if (result.success) {
        mainPage.classList.remove('active');
        connectionPage.classList.add('active');

        // 清空输入
        document.getElementById('password').value = '';
        selectedFonts.clear();
        customFonts = [];
        selectedWallpaper = null;
      }
    });
  } else {
    console.error('[ERROR] Disconnect button not found');
  }

  // 标签页切换
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const tabName = btn.dataset.tab;
      console.log('[DEBUG] Tab button clicked:', tabName);

      // 更新按钮状态
      tabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      // 更新内容显示
      tabContents.forEach(content => {
        content.classList.remove('active');
      });

      if (tabName === 'fonts') {
        const fontsTab = document.getElementById('fontsTab');
        if (fontsTab) fontsTab.classList.add('active');
      } else if (tabName === 'wallpaper') {
        const wallpaperTab = document.getElementById('wallpaperTab');
        if (wallpaperTab) wallpaperTab.classList.add('active');
      }
    });
  });

  // 加载内置字体
  async function loadBuiltinFonts() {
    console.log('[DEBUG] Loading builtin fonts...');
    try {
      const fonts = await window.electronAPI.getBuiltinFonts();
      console.log('[DEBUG] Loaded fonts:', fonts.length);

      if (!builtinFontsList) {
        console.error('[ERROR] builtinFontsList element not found');
        return;
      }

      builtinFontsList.innerHTML = '';
      fonts.forEach(font => {
        const fontItem = document.createElement('div');
        fontItem.className = 'font-item';
        fontItem.innerHTML = `
          <div class="font-name">${font.name}</div>
          <div class="font-count">${font.files.length} 个文件</div>
        `;

        fontItem.addEventListener('click', () => {
          console.log('[DEBUG] Font item clicked:', font.name);
          fontItem.classList.toggle('selected');

          if (fontItem.classList.contains('selected')) {
            font.files.forEach(file => selectedFonts.add(file));
          } else {
            font.files.forEach(file => selectedFonts.delete(file));
          }

          updateInstallButton();
        });

        builtinFontsList.appendChild(fontItem);
      });
    } catch (error) {
      console.error('[ERROR] Failed to load fonts:', error);
    }
  }

  // 选择自定义字体
  if (selectCustomFontsBtn) {
    selectCustomFontsBtn.addEventListener('click', async () => {
      console.log('[DEBUG] Select custom fonts button clicked');
      try {
        const filePaths = await window.electronAPI.selectCustomFonts();
        console.log('[DEBUG] Selected font files:', filePaths);

        filePaths.forEach(path => {
          if (!customFonts.includes(path)) {
            customFonts.push(path);
            selectedFonts.add(path);

            const fileName = path.split('/').pop();
            const fontItem = document.createElement('div');
            fontItem.className = 'custom-font-item';
            fontItem.innerHTML = `
              <span class="custom-font-name">${fileName}</span>
              <button class="remove-font-btn" data-path="${path}">移除</button>
            `;

            fontItem.querySelector('.remove-font-btn').addEventListener('click', (e) => {
              console.log('[DEBUG] Remove font button clicked');
              e.stopPropagation(); // 阻止事件冒泡
              const pathToRemove = e.target.dataset.path;
              customFonts = customFonts.filter(p => p !== pathToRemove);
              selectedFonts.delete(pathToRemove);
              fontItem.remove();
              updateInstallButton();
            });

            if (customFontsList) {
              customFontsList.appendChild(fontItem);
            }
          }
        });

        updateInstallButton();
      } catch (error) {
        console.error('[ERROR] Failed to select custom fonts:', error);
      }
    });
  }

  // 更新安装按钮状态
  function updateInstallButton() {
    if (!installFontsBtn) return;

    installFontsBtn.disabled = selectedFonts.size === 0;
    installFontsBtn.textContent = selectedFonts.size > 0
      ? `安装选中的字体 (${selectedFonts.size})`
      : '安装选中的字体';
  }

  // 安装字体
  if (installFontsBtn) {
    installFontsBtn.addEventListener('click', async () => {
      console.log('[DEBUG] Install fonts button clicked');
      console.log('[DEBUG] Selected fonts:', Array.from(selectedFonts));

      if (selectedFonts.size === 0) return;

      installFontsBtn.disabled = true;
      installFontsBtn.innerHTML = '正在安装<span class="loading"></span>';
      showStatus(fontStatus, '正在安装字体...', 'info');

      try {
        const result = await window.electronAPI.installFonts(Array.from(selectedFonts));
        console.log('[DEBUG] Install result:', result);

        if (result.success) {
          // 对于包含换行的成功消息，使用特殊显示方式
          if (result.message && result.message.includes('\n')) {
            fontStatus.innerHTML = result.message.split('\n').map(line => {
              if (line.startsWith('请手动重启')) {
                return `<div style="margin: 10px 0; font-weight: bold;">${line}</div>`;
              } else if (line.match(/^\d\./)) {
                return `<div style="margin: 2px 0 2px 20px;">${line}</div>`;
              } else if (line) {
                return `<div style="margin: 5px 0;">${line}</div>`;
              }
              return '';
            }).filter(line => line).join('');
            fontStatus.className = 'status-message show success';

            // 成功消息显示更长时间
            setTimeout(() => {
              fontStatus.classList.remove('show');
            }, 10000); // 10秒
          } else {
            showStatus(fontStatus, result.message, 'success');
          }

          // 清空选择
          selectedFonts.clear();
          customFonts = [];
          if (customFontsList) customFontsList.innerHTML = '';
          document.querySelectorAll('.font-item.selected').forEach(item => {
            item.classList.remove('selected');
          });
          updateInstallButton();
        } else {
          showStatus(fontStatus, result.message, 'error');
        }
      } catch (error) {
        console.error('[ERROR] Install fonts error:', error);
        showStatus(fontStatus, `安装失败: ${error.message}`, 'error');
      } finally {
        installFontsBtn.disabled = false;
        installFontsBtn.textContent = '安装选中的字体';
      }
    });
  }

  // 设备选择器事件监听
  const deviceRadios = document.querySelectorAll('input[name="deviceType"]');
  deviceRadios.forEach(radio => {
    radio.addEventListener('change', () => {
      console.log('[DEBUG] Device type changed to:', radio.value);

      // 更新分辨率提示
      const deviceInfo = {
        'rm2': { width: 1870, height: 2460, name: 'reMarkable 2' },
        'rmp': { width: 1620, height: 2160, name: 'reMarkable Paper Pro' },
        'rmpm': { width: 954, height: 1696, name: 'reMarkable Paper Pro Move' }
      };

      const selected = deviceInfo[radio.value];
      if (selected) {
        console.log(`[DEBUG] Selected device: ${selected.name} (${selected.width}x${selected.height})`);
      }
    });
  });

  // 裁剪框相关变量
  let cropData = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    scale: 1
  };
  let isDragging = false;
  let isResizing = false;
  let startX = 0;
  let startY = 0;
  let startLeft = 0;
  let startTop = 0;
  let startWidth = 0;
  let startHeight = 0;
  let currentHandle = null;
  let imageNaturalWidth = 0;
  let imageNaturalHeight = 0;
  let imageDisplayWidth = 0;
  let imageDisplayHeight = 0;
  let currentZoomScale = 1;  // 添加变量来跟踪当前的缩放比例

  // 初始化裁剪框
  function initCropBox(img) {
    const previewBox = document.getElementById('wallpaperPreview');
    const canvas = document.getElementById('previewCanvas');
    const cropBoxEl = document.getElementById('cropBox');
    const cropControls = document.querySelector('.crop-controls');
    const zoomSlider = document.getElementById('zoomSlider');
    const zoomValue = document.getElementById('zoomValue');

    // 隐藏占位符
    const placeholder = previewBox.querySelector('.preview-placeholder');
    if (placeholder) placeholder.style.display = 'none';

    // 获取选中的设备分辨率
    const deviceType = document.querySelector('input[name="deviceType"]:checked')?.value || 'rm2';
    const deviceResolutions = {
      'rm2': { width: 1870, height: 2460 },
      'rmp': { width: 1620, height: 2160 },
      'rmpm': { width: 954, height: 1696 }
    };
    const targetRes = deviceResolutions[deviceType];
    const aspectRatio = targetRes.width / targetRes.height;

    // 显示canvas和控制器
    canvas.style.display = 'block';
    cropBoxEl.style.display = 'block';
    cropControls.style.display = 'block';

    // 重置缩放滑块
    currentZoomScale = 1;
    zoomSlider.value = 100;
    zoomValue.textContent = '100%';

    // 设置canvas
    const ctx = canvas.getContext('2d');
    const previewBoxRect = previewBox.getBoundingClientRect();

    // 加载图片
    const imgEl = new Image();
    imgEl.onload = function() {
      imageNaturalWidth = imgEl.naturalWidth;
      imageNaturalHeight = imgEl.naturalHeight;

      // 计算图片显示尺寸
      const maxWidth = previewBoxRect.width - 20;
      const maxHeight = previewBoxRect.height - 20;
      let scale = Math.min(maxWidth / imageNaturalWidth, maxHeight / imageNaturalHeight);

      imageDisplayWidth = imageNaturalWidth * scale;
      imageDisplayHeight = imageNaturalHeight * scale;

      // 设置canvas尺寸
      canvas.width = imageDisplayWidth;
      canvas.height = imageDisplayHeight;
      canvas.style.width = imageDisplayWidth + 'px';
      canvas.style.height = imageDisplayHeight + 'px';

      // 居中canvas
      canvas.style.left = (previewBoxRect.width - imageDisplayWidth) / 2 + 'px';
      canvas.style.top = (previewBoxRect.height - imageDisplayHeight) / 2 + 'px';

      // 绘制图片
      ctx.drawImage(imgEl, 0, 0, imageDisplayWidth, imageDisplayHeight);

      // 初始化裁剪框（居中，覆盖60%的面积）
      const cropWidth = Math.min(imageDisplayWidth * 0.6, imageDisplayHeight * 0.6 * aspectRatio);
      const cropHeight = cropWidth / aspectRatio;

      cropData.width = cropWidth;
      cropData.height = cropHeight;
      cropData.x = (imageDisplayWidth - cropWidth) / 2;
      cropData.y = (imageDisplayHeight - cropHeight) / 2;

      updateCropBox();
    };
    imgEl.src = img.src;

    // 更新裁剪框位置和大小
    function updateCropBox() {
      const canvasRect = canvas.getBoundingClientRect();
      const previewRect = previewBox.getBoundingClientRect();

      cropBoxEl.style.width = cropData.width + 'px';
      cropBoxEl.style.height = cropData.height + 'px';
      cropBoxEl.style.left = (canvasRect.left - previewRect.left + cropData.x) + 'px';
      cropBoxEl.style.top = (canvasRect.top - previewRect.top + cropData.y) + 'px';
    }

    // 缩放功能
    zoomSlider.addEventListener('input', function() {
      currentZoomScale = this.value / 100;
      zoomValue.textContent = this.value + '%';

      // 基础缩放比例（适应容器）
      const baseScale = Math.min((previewBoxRect.width - 20) / imageNaturalWidth, (previewBoxRect.height - 20) / imageNaturalHeight);

      // 应用用户缩放
      const finalScale = baseScale * currentZoomScale;

      // 重新计算显示尺寸
      imageDisplayWidth = imageNaturalWidth * finalScale;
      imageDisplayHeight = imageNaturalHeight * finalScale;

      canvas.width = imageDisplayWidth;
      canvas.height = imageDisplayHeight;
      canvas.style.width = imageDisplayWidth + 'px';
      canvas.style.height = imageDisplayHeight + 'px';

      // 居中canvas
      canvas.style.left = (previewBoxRect.width - imageDisplayWidth) / 2 + 'px';
      canvas.style.top = (previewBoxRect.height - imageDisplayHeight) / 2 + 'px';

      // 重绘图片
      ctx.drawImage(imgEl, 0, 0, imageDisplayWidth, imageDisplayHeight);

      // 调整裁剪框
      cropData.width = Math.min(cropData.width, imageDisplayWidth);
      cropData.height = Math.min(cropData.height, imageDisplayHeight);
      cropData.x = Math.min(cropData.x, imageDisplayWidth - cropData.width);
      cropData.y = Math.min(cropData.y, imageDisplayHeight - cropData.height);

      updateCropBox();
    });

    // 拖动裁剪框
    cropBoxEl.addEventListener('mousedown', function(e) {
      if (e.target.classList.contains('crop-handle')) {
        // 调整大小
        isResizing = true;
        currentHandle = e.target.className.split(' ')[1];
        startX = e.clientX;
        startY = e.clientY;
        startWidth = cropData.width;
        startHeight = cropData.height;
        startLeft = cropData.x;
        startTop = cropData.y;
      } else {
        // 拖动
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;
        startLeft = cropData.x;
        startTop = cropData.y;
      }
      e.preventDefault();
    });

    document.addEventListener('mousemove', function(e) {
      if (isDragging) {
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;

        cropData.x = Math.max(0, Math.min(startLeft + dx, imageDisplayWidth - cropData.width));
        cropData.y = Math.max(0, Math.min(startTop + dy, imageDisplayHeight - cropData.height));

        updateCropBox();
      } else if (isResizing) {
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        const aspectRatio = targetRes.width / targetRes.height;

        switch(currentHandle) {
          case 'crop-handle-se':
            cropData.width = Math.max(50, Math.min(startWidth + dx, imageDisplayWidth - cropData.x));
            cropData.height = cropData.width / aspectRatio;
            break;
          case 'crop-handle-sw':
            cropData.width = Math.max(50, Math.min(startWidth - dx, startLeft + startWidth));
            cropData.height = cropData.width / aspectRatio;
            cropData.x = startLeft + startWidth - cropData.width;
            break;
          case 'crop-handle-ne':
            cropData.width = Math.max(50, Math.min(startWidth + dx, imageDisplayWidth - cropData.x));
            cropData.height = cropData.width / aspectRatio;
            cropData.y = startTop + startHeight - cropData.height;
            break;
          case 'crop-handle-nw':
            cropData.width = Math.max(50, Math.min(startWidth - dx, startLeft + startWidth));
            cropData.height = cropData.width / aspectRatio;
            cropData.x = startLeft + startWidth - cropData.width;
            cropData.y = startTop + startHeight - cropData.height;
            break;
          case 'crop-handle-e':
            cropData.width = Math.max(50, Math.min(startWidth + dx, imageDisplayWidth - cropData.x));
            cropData.height = cropData.width / aspectRatio;
            break;
          case 'crop-handle-w':
            cropData.width = Math.max(50, Math.min(startWidth - dx, startLeft + startWidth));
            cropData.height = cropData.width / aspectRatio;
            cropData.x = startLeft + startWidth - cropData.width;
            break;
          case 'crop-handle-s':
            cropData.height = Math.max(50 / aspectRatio, Math.min(startHeight + dy, imageDisplayHeight - cropData.y));
            cropData.width = cropData.height * aspectRatio;
            break;
          case 'crop-handle-n':
            cropData.height = Math.max(50 / aspectRatio, Math.min(startHeight - dy, startTop + startHeight));
            cropData.width = cropData.height * aspectRatio;
            cropData.y = startTop + startHeight - cropData.height;
            break;
        }

        updateCropBox();
      }
    });

    document.addEventListener('mouseup', function() {
      isDragging = false;
      isResizing = false;
      currentHandle = null;
    });

    // 设备切换时更新裁剪框比例
    document.querySelectorAll('input[name="deviceType"]').forEach(radio => {
      radio.addEventListener('change', function() {
        if (canvas.style.display === 'block') {
          const newDevice = this.value;
          const newRes = deviceResolutions[newDevice];
          const newAspectRatio = newRes.width / newRes.height;

          // 调整裁剪框比例
          cropData.height = cropData.width / newAspectRatio;
          if (cropData.height > imageDisplayHeight) {
            cropData.height = imageDisplayHeight;
            cropData.width = cropData.height * newAspectRatio;
          }

          updateCropBox();
        }
      });
    });
  }

  // 选择壁纸
  if (selectWallpaperBtn) {
    selectWallpaperBtn.addEventListener('click', async () => {
      console.log('[DEBUG] Select wallpaper button clicked');
      try {
        const imagePath = await window.electronAPI.selectWallpaper();
        console.log('[DEBUG] Selected wallpaper:', imagePath);

        if (imagePath) {
          selectedWallpaper = imagePath;

          // 显示预览并初始化裁剪框
          if (wallpaperPreview) {
            const img = document.createElement('img');
            img.src = `file://${imagePath}`;
            img.onload = function() {
              initCropBox(img);
            };
          }

          if (setWallpaperBtn) setWallpaperBtn.disabled = false;
        }
      } catch (error) {
        console.error('[ERROR] Select wallpaper error:', error);
      }
    });
  }

  // 设置壁纸
  if (setWallpaperBtn) {
    setWallpaperBtn.addEventListener('click', async () => {
      console.log('[DEBUG] Set wallpaper button clicked');
      console.log('[DEBUG] Selected wallpaper:', selectedWallpaper);

      if (!selectedWallpaper) return;

      setWallpaperBtn.disabled = true;
      setWallpaperBtn.innerHTML = '正在设置<span class="loading"></span>';
      showStatus(wallpaperStatus, '正在设置壁纸...', 'info');

      // 获取选中的设备类型
      const deviceTypeElement = document.querySelector('input[name="deviceType"]:checked');
      const deviceType = deviceTypeElement ? deviceTypeElement.value : 'rm2';
      console.log('[DEBUG] Selected device type:', deviceType);

      // 计算实际的裁剪参数（转换回原始图片坐标）
      let cropParams = null;
      if (imageNaturalWidth > 0 && imageDisplayWidth > 0) {
        const scaleRatio = imageNaturalWidth / imageDisplayWidth;
        cropParams = {
          x: Math.round(cropData.x * scaleRatio),
          y: Math.round(cropData.y * scaleRatio),
          width: Math.round(cropData.width * scaleRatio),
          height: Math.round(cropData.height * scaleRatio)
        };
        console.log('[DEBUG] Image dimensions - Natural:', imageNaturalWidth, 'x', imageNaturalHeight);
        console.log('[DEBUG] Image dimensions - Display:', imageDisplayWidth, 'x', imageDisplayHeight);
        console.log('[DEBUG] Scale ratio:', scaleRatio);
        console.log('[DEBUG] Crop data (display coords):', cropData);
        console.log('[DEBUG] Crop params (natural coords):', cropParams);
      }

      try {
        const result = await window.electronAPI.setWallpaper(selectedWallpaper, deviceType, cropParams);
        console.log('[DEBUG] Set wallpaper result:', result);

        if (result.success) {
          // 处理多行消息
          if (result.message && result.message.includes('\n')) {
            wallpaperStatus.innerHTML = result.message.split('\n').map(line => {
              if (line) {
                return `<div style="margin: 3px 0;">${line}</div>`;
              }
              return '';
            }).filter(line => line).join('');
            wallpaperStatus.className = 'status-message show success';

            // 成功消息显示更长时间
            setTimeout(() => {
              wallpaperStatus.classList.remove('show');
            }, 5000);
          } else {
            showStatus(wallpaperStatus, result.message, 'success');
          }
        } else {
          showStatus(wallpaperStatus, result.message, 'error');
        }
      } catch (error) {
        console.error('[ERROR] Set wallpaper error:', error);
        showStatus(wallpaperStatus, `设置失败: ${error.message}`, 'error');
      } finally {
        setWallpaperBtn.disabled = false;
        setWallpaperBtn.textContent = '设置为壁纸';
      }
    });
  }

  // 恢复默认壁纸
  if (restoreDefaultBtn) {
    restoreDefaultBtn.addEventListener('click', async () => {
      console.log('[DEBUG] Restore default button clicked');
      restoreDefaultBtn.disabled = true;
      restoreDefaultBtn.innerHTML = '正在恢复<span class="loading"></span>';
      showStatus(wallpaperStatus, '正在恢复默认壁纸...', 'info');

      try {
        const result = await window.electronAPI.restoreDefaultWallpaper();
        console.log('[DEBUG] Restore result:', result);

        if (result.success) {
          // 处理多行消息
          if (result.message && result.message.includes('\n')) {
            wallpaperStatus.innerHTML = result.message.split('\n').map(line => {
              if (line) {
                return `<div style="margin: 3px 0;">${line}</div>`;
              }
              return '';
            }).filter(line => line).join('');
            wallpaperStatus.className = 'status-message show success';

            // 成功消息显示更长时间
            setTimeout(() => {
              wallpaperStatus.classList.remove('show');
            }, 5000);
          } else {
            showStatus(wallpaperStatus, result.message, 'success');
          }

          if (wallpaperPreview) {
            // 清空预览区域
            const canvas = document.getElementById('previewCanvas');
            const cropBox = document.getElementById('cropBox');
            const cropControls = document.querySelector('.crop-controls');
            const placeholder = wallpaperPreview.querySelector('.preview-placeholder');

            if (canvas) canvas.style.display = 'none';
            if (cropBox) cropBox.style.display = 'none';
            if (cropControls) cropControls.style.display = 'none';
            if (placeholder) {
              placeholder.style.display = 'block';
              placeholder.textContent = '暂无预览';
            } else {
              wallpaperPreview.innerHTML = '<span class="preview-placeholder">暂无预览</span>';
            }
          }
          selectedWallpaper = null;
          if (setWallpaperBtn) setWallpaperBtn.disabled = true;
        } else {
          showStatus(wallpaperStatus, result.message, 'error');
        }
      } catch (error) {
        console.error('[ERROR] Restore wallpaper error:', error);
        showStatus(wallpaperStatus, `恢复失败: ${error.message}`, 'error');
      } finally {
        restoreDefaultBtn.disabled = false;
        restoreDefaultBtn.textContent = '恢复默认';
      }
    });
  }

  // 回车键触发连接
  const passwordInput = document.getElementById('password');
  if (passwordInput) {
    passwordInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        console.log('[DEBUG] Enter key pressed in password field');
        if (connectBtn) connectBtn.click();
      }
    });
  }

  // 检查 electronAPI 是否可用
  console.log('[DEBUG] Available APIs:', window.electronAPI ? Object.keys(window.electronAPI) : 'No electronAPI');

  // 添加全局点击事件监听器来调试
  document.addEventListener('click', (e) => {
    console.log('[DEBUG] Global click event:', {
      target: e.target.tagName,
      id: e.target.id,
      className: e.target.className,
      nodeName: e.target.nodeName
    });
  }, true);

  console.log('[DEBUG] Application initialized successfully');
}