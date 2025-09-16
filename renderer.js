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

      try {
        console.log('[DEBUG] Calling electronAPI.connectSSH...');
        const result = await window.electronAPI.connectSSH({ ip, username, password });
        console.log('[DEBUG] SSH connection result:', result);

        if (result.success) {
          showStatus(connectionStatus, '连接成功！', 'success');
          setTimeout(() => {
            connectionPage.classList.remove('active');
            mainPage.classList.add('active');
            loadBuiltinFonts();
          }, 1000);
        } else {
          showStatus(connectionStatus, result.message || '连接失败', 'error');
        }
      } catch (error) {
        console.error('[ERROR] Connection error:', error);
        showStatus(connectionStatus, error.message || '连接失败', 'error');
      } finally {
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
          showStatus(fontStatus, result.message, 'success');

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

  // 选择壁纸
  if (selectWallpaperBtn) {
    selectWallpaperBtn.addEventListener('click', async () => {
      console.log('[DEBUG] Select wallpaper button clicked');
      try {
        const imagePath = await window.electronAPI.selectWallpaper();
        console.log('[DEBUG] Selected wallpaper:', imagePath);

        if (imagePath) {
          selectedWallpaper = imagePath;

          // 显示预览
          if (wallpaperPreview) {
            const img = document.createElement('img');
            img.src = `file://${imagePath}`;
            wallpaperPreview.innerHTML = '';
            wallpaperPreview.appendChild(img);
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

      try {
        const result = await window.electronAPI.setWallpaper(selectedWallpaper);
        console.log('[DEBUG] Set wallpaper result:', result);

        if (result.success) {
          showStatus(wallpaperStatus, result.message, 'success');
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
          showStatus(wallpaperStatus, result.message, 'success');
          if (wallpaperPreview) {
            wallpaperPreview.innerHTML = '<span>暂无预览</span>';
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