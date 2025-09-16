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

  // 图片预览相关变量
  let imageState = {
    // 图片原始尺寸
    naturalWidth: 0,
    naturalHeight: 0,
    // 图片当前缩放比例
    scale: 1,
    minScale: 0.5,
    maxScale: 3,
    // 图片当前位置（相对于预览框中心的偏移）
    offsetX: 0,
    offsetY: 0,
    // 预览框尺寸
    viewportWidth: 0,
    viewportHeight: 0,
    // 设备尺寸
    deviceWidth: 0,
    deviceHeight: 0
  };

  // 拖动相关变量
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartOffsetX = 0;
  let dragStartOffsetY = 0;

  // 缩放相关变量
  let zoomCenter = { x: 0, y: 0 };
  let smoothZoomAnimation = null;

  // 初始化图片预览
  function initImagePreview(img) {
    const previewBox = document.getElementById('wallpaperPreview');
    const canvas = document.getElementById('previewCanvas');
    const cropBoxEl = document.getElementById('cropBox');
    const cropControls = document.querySelector('.crop-controls');
    const zoomSlider = document.getElementById('zoomSlider');
    const zoomValue = document.getElementById('zoomValue');

    // 隐藏占位符和旧的裁剪框
    const placeholder = previewBox.querySelector('.preview-placeholder');
    if (placeholder) placeholder.style.display = 'none';
    if (cropBoxEl) cropBoxEl.style.display = 'none'; // 隐藏旧的裁剪框

    // 获取选中的设备分辨率
    const deviceType = document.querySelector('input[name="deviceType"]:checked')?.value || 'rm2';
    const deviceResolutions = {
      'rm2': { width: 1870, height: 2460 },
      'rmp': { width: 1620, height: 2160 },
      'rmpm': { width: 954, height: 1696 }
    };
    const targetRes = deviceResolutions[deviceType];
    const aspectRatio = targetRes.width / targetRes.height;

    // 更新imageState的设备信息
    imageState.deviceWidth = targetRes.width;
    imageState.deviceHeight = targetRes.height;

    // 显示canvas和控制器
    canvas.style.display = 'block';
    cropControls.style.display = 'block';

    // 设置canvas和预览框
    const ctx = canvas.getContext('2d');
    const previewBoxRect = previewBox.getBoundingClientRect();

    // 计算预览框尺寸（保持设备比例，适应容器）
    const maxViewportWidth = previewBoxRect.width - 40;
    const maxViewportHeight = previewBoxRect.height - 40;

    let viewportWidth, viewportHeight;
    if (maxViewportWidth / maxViewportHeight > aspectRatio) {
      // 高度受限
      viewportHeight = maxViewportHeight;
      viewportWidth = viewportHeight * aspectRatio;
    } else {
      // 宽度受限
      viewportWidth = maxViewportWidth;
      viewportHeight = viewportWidth / aspectRatio;
    }

    imageState.viewportWidth = viewportWidth;
    imageState.viewportHeight = viewportHeight;

    // 设置canvas尺寸为预览框尺寸
    canvas.width = viewportWidth;
    canvas.height = viewportHeight;
    canvas.style.width = viewportWidth + 'px';
    canvas.style.height = viewportHeight + 'px';

    // 居中canvas
    canvas.style.left = (previewBoxRect.width - viewportWidth) / 2 + 'px';
    canvas.style.top = (previewBoxRect.height - viewportHeight) / 2 + 'px';

    // 为canvas添加边框样式，明确显示预览区域
    canvas.style.border = '2px solid #667eea';
    canvas.style.borderRadius = '8px';
    canvas.style.boxShadow = '0 4px 12px rgba(102, 126, 234, 0.2)';
    canvas.style.cursor = 'move';

    // 加载图片
    const imgEl = new Image();
    imgEl.onload = function() {
      imageState.naturalWidth = imgEl.naturalWidth;
      imageState.naturalHeight = imgEl.naturalHeight;

      // 计算初始缩放比例（确保图片覆盖整个预览框）
      const scaleToFitWidth = viewportWidth / imgEl.naturalWidth;
      const scaleToFitHeight = viewportHeight / imgEl.naturalHeight;
      imageState.scale = Math.max(scaleToFitWidth, scaleToFitHeight) * 1.1; // 稍微放大一点，确保覆盖

      // 设置缩放限制
      imageState.minScale = Math.max(scaleToFitWidth, scaleToFitHeight);
      imageState.maxScale = imageState.minScale * 4;

      // 初始位置居中
      imageState.offsetX = 0;
      imageState.offsetY = 0;

      // 初始绘制
      renderImage();

      // 更新缩放滑块
      updateZoomSlider();
    };
    imgEl.src = img.src;

    // 渲染图片
    function renderImage() {
      // 清空画布
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // 计算图片在canvas中的绘制参数
      const imgWidth = imageState.naturalWidth * imageState.scale;
      const imgHeight = imageState.naturalHeight * imageState.scale;

      // 绘制位置（从中心点偏移）
      const drawX = (canvas.width - imgWidth) / 2 + imageState.offsetX;
      const drawY = (canvas.height - imgHeight) / 2 + imageState.offsetY;

      // 绘制图片
      ctx.drawImage(imgEl, drawX, drawY, imgWidth, imgHeight);

      // 添加视觉提示：在边缘添加淡色边框表示预览区域
      ctx.strokeStyle = 'rgba(102, 126, 234, 0.3)';
      ctx.lineWidth = 1;
      ctx.strokeRect(0, 0, canvas.width, canvas.height);
    }

    // 更新缩放滑块
    function updateZoomSlider() {
      const percentage = ((imageState.scale - imageState.minScale) / (imageState.maxScale - imageState.minScale)) * 150 + 50;
      zoomSlider.value = percentage;
      zoomValue.textContent = Math.round(percentage) + '%';
    }

    // 限制图片位置，确保不会完全移出预览框
    function constrainImagePosition() {
      const imgWidth = imageState.naturalWidth * imageState.scale;
      const imgHeight = imageState.naturalHeight * imageState.scale;

      const maxOffsetX = Math.max(0, (imgWidth - canvas.width) / 2);
      const maxOffsetY = Math.max(0, (imgHeight - canvas.height) / 2);

      imageState.offsetX = Math.max(-maxOffsetX, Math.min(maxOffsetX, imageState.offsetX));
      imageState.offsetY = Math.max(-maxOffsetY, Math.min(maxOffsetY, imageState.offsetY));
    }

    // 处理鼠标拖动
    canvas.addEventListener('mousedown', function(e) {
      isDragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragStartOffsetX = imageState.offsetX;
      dragStartOffsetY = imageState.offsetY;
      canvas.style.cursor = 'grabbing';
      canvas.classList.add('dragging');
      e.preventDefault();
    });

    document.addEventListener('mousemove', function(e) {
      if (isDragging) {
        const dx = e.clientX - dragStartX;
        const dy = e.clientY - dragStartY;

        imageState.offsetX = dragStartOffsetX + dx;
        imageState.offsetY = dragStartOffsetY + dy;

        constrainImagePosition();
        renderImage();
      }
    });

    document.addEventListener('mouseup', function() {
      if (isDragging) {
        isDragging = false;
        canvas.style.cursor = 'move';
        canvas.classList.remove('dragging');
      }
    });

    // 处理鼠标滚轮缩放
    canvas.addEventListener('wheel', function(e) {
      e.preventDefault();

      // 获取鼠标相对于canvas的位置
      const rect = canvas.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      // 计算缩放前鼠标位置对应的图片坐标
      const imgWidth = imageState.naturalWidth * imageState.scale;
      const imgHeight = imageState.naturalHeight * imageState.scale;
      const imgX = (canvas.width - imgWidth) / 2 + imageState.offsetX;
      const imgY = (canvas.height - imgHeight) / 2 + imageState.offsetY;

      const beforeX = (mouseX - imgX) / imageState.scale;
      const beforeY = (mouseY - imgY) / imageState.scale;

      // 计算新的缩放比例
      const delta = e.deltaY > 0 ? 0.9 : 1.1;
      const newScale = Math.max(imageState.minScale, Math.min(imageState.maxScale, imageState.scale * delta));

      if (newScale !== imageState.scale) {
        imageState.scale = newScale;

        // 计算缩放后的位置，保持鼠标位置下的点不动
        const afterImgWidth = imageState.naturalWidth * newScale;
        const afterImgHeight = imageState.naturalHeight * newScale;

        const afterX = beforeX * newScale;
        const afterY = beforeY * newScale;

        imageState.offsetX = mouseX - afterX - (canvas.width - afterImgWidth) / 2;
        imageState.offsetY = mouseY - afterY - (canvas.height - afterImgHeight) / 2;

        constrainImagePosition();
        renderImage();
        updateZoomSlider();
      }
    });

    // 处理滑块缩放
    zoomSlider.addEventListener('input', function() {
      const percentage = parseFloat(this.value);
      zoomValue.textContent = Math.round(percentage) + '%';

      // 转换为实际缩放值
      const normalizedValue = (percentage - 50) / 150;
      imageState.scale = imageState.minScale + normalizedValue * (imageState.maxScale - imageState.minScale);

      constrainImagePosition();
      renderImage();
    });

    // 双击重置
    canvas.addEventListener('dblclick', function(e) {
      e.preventDefault();

      // 重置到初始状态
      const scaleToFitWidth = canvas.width / imageState.naturalWidth;
      const scaleToFitHeight = canvas.height / imageState.naturalHeight;
      imageState.scale = Math.max(scaleToFitWidth, scaleToFitHeight) * 1.1;
      imageState.offsetX = 0;
      imageState.offsetY = 0;

      renderImage();
      updateZoomSlider();
    });

    // 设备切换时更新预览
    document.querySelectorAll('input[name="deviceType"]').forEach(radio => {
      radio.addEventListener('change', function() {
        if (canvas.style.display === 'block' && imgEl.complete) {
          const newDevice = this.value;
          const newRes = deviceResolutions[newDevice];
          const newAspectRatio = newRes.width / newRes.height;

          // 更新设备信息
          imageState.deviceWidth = newRes.width;
          imageState.deviceHeight = newRes.height;

          // 重新计算预览框尺寸
          const previewBoxRect = previewBox.getBoundingClientRect();
          const maxViewportWidth = previewBoxRect.width - 40;
          const maxViewportHeight = previewBoxRect.height - 40;

          let viewportWidth, viewportHeight;
          if (maxViewportWidth / maxViewportHeight > newAspectRatio) {
            viewportHeight = maxViewportHeight;
            viewportWidth = viewportHeight * newAspectRatio;
          } else {
            viewportWidth = maxViewportWidth;
            viewportHeight = viewportWidth / newAspectRatio;
          }

          imageState.viewportWidth = viewportWidth;
          imageState.viewportHeight = viewportHeight;

          // 更新canvas尺寸
          canvas.width = viewportWidth;
          canvas.height = viewportHeight;
          canvas.style.width = viewportWidth + 'px';
          canvas.style.height = viewportHeight + 'px';

          // 重新居中canvas
          canvas.style.left = (previewBoxRect.width - viewportWidth) / 2 + 'px';
          canvas.style.top = (previewBoxRect.height - viewportHeight) / 2 + 'px';

          // 重新计算缩放限制
          const scaleToFitWidth = viewportWidth / imageState.naturalWidth;
          const scaleToFitHeight = viewportHeight / imageState.naturalHeight;
          imageState.minScale = Math.max(scaleToFitWidth, scaleToFitHeight);
          imageState.maxScale = imageState.minScale * 4;

          // 调整当前缩放
          if (imageState.scale < imageState.minScale) {
            imageState.scale = imageState.minScale * 1.1;
          }

          constrainImagePosition();
          renderImage();
          updateZoomSlider();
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

          // 显示预览并初始化新的交互模式
          if (wallpaperPreview) {
            const img = document.createElement('img');
            img.src = `file://${imagePath}`;
            img.onload = function() {
              initImagePreview(img);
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

      // 计算实际的裁剪参数（基于新的交互方式）
      let cropParams = null;
      if (imageState.naturalWidth > 0 && imageState.viewportWidth > 0) {
        // 计算图片在预览框中的实际绘制位置和大小
        const imgWidth = imageState.naturalWidth * imageState.scale;
        const imgHeight = imageState.naturalHeight * imageState.scale;
        const drawX = (imageState.viewportWidth - imgWidth) / 2 + imageState.offsetX;
        const drawY = (imageState.viewportHeight - imgHeight) / 2 + imageState.offsetY;

        // 计算预览框对应到原始图片的裁剪区域
        // 预览框左上角在图片上的位置
        const cropX = -drawX / imageState.scale;
        const cropY = -drawY / imageState.scale;
        // 预览框的尺寸对应到原始图片的尺寸
        const cropWidth = imageState.viewportWidth / imageState.scale;
        const cropHeight = imageState.viewportHeight / imageState.scale;

        // 确保裁剪参数正确，不限制宽高，让ImageMagick处理边界
        // 这样可以确保输出图片始终是完整的设备分辨率
        cropParams = {
          x: Math.round(Math.max(0, cropX)),
          y: Math.round(Math.max(0, cropY)),
          width: Math.round(cropWidth),  // 不限制宽度
          height: Math.round(cropHeight)  // 不限制高度
        };

        // 如果裁剪区域超出图片边界，调整裁剪参数
        if (cropParams.x + cropParams.width > imageState.naturalWidth) {
          cropParams.width = imageState.naturalWidth - cropParams.x;
        }
        if (cropParams.y + cropParams.height > imageState.naturalHeight) {
          cropParams.height = imageState.naturalHeight - cropParams.y;
        }

        // 验证裁剪参数的有效性
        if (cropParams.width <= 0 || cropParams.height <= 0) {
          console.warn('[DEBUG] Invalid crop params, using full image');
          cropParams = null;  // 使用完整图片
        }

        console.log('[DEBUG] Image state:', imageState);
        console.log('[DEBUG] Viewport size:', imageState.viewportWidth, 'x', imageState.viewportHeight);
        console.log('[DEBUG] Image draw position:', drawX, drawY);
        console.log('[DEBUG] Crop params (natural coords):', cropParams);

        // 计算裁剪后的宽高比
        if (cropParams) {
          const cropAspectRatio = cropParams.width / cropParams.height;
          const targetAspectRatio = imageState.deviceWidth / imageState.deviceHeight;
          console.log('[DEBUG] Crop aspect ratio:', cropAspectRatio, 'Target aspect ratio:', targetAspectRatio);
        }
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