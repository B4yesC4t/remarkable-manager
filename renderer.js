// 使用预加载脚本暴露的安全 API
// window.electronAPI 由 preload.js 通过 contextBridge 提供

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

// 显示状态消息
function showStatus(element, message, type = 'info') {
  element.textContent = message;
  element.className = `status-message show ${type}`;

  if (type !== 'error') {
    setTimeout(() => {
      element.classList.remove('show');
    }, 3000);
  }
}

// 连接设备
connectBtn.addEventListener('click', async () => {
  const ip = document.getElementById('deviceIp').value.trim();
  const username = document.getElementById('username').value.trim() || 'root';
  const password = document.getElementById('password').value.trim();

  if (!ip || !password) {
    showStatus(connectionStatus, '请填写 IP 地址和密码', 'error');
    return;
  }

  connectBtn.disabled = true;
  connectBtn.innerHTML = '连接中<span class="loading"></span>';
  showStatus(connectionStatus, '正在连接设备...', 'info');

  try {
    const result = await window.electronAPI.connectSSH({ ip, username, password });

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
    showStatus(connectionStatus, error.message || '连接失败', 'error');
  } finally {
    connectBtn.disabled = false;
    connectBtn.innerHTML = '连接设备';
  }
});

// 断开连接
disconnectBtn.addEventListener('click', async () => {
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

// 标签页切换
tabBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const tabName = btn.dataset.tab;

    // 更新按钮状态
    tabBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    // 更新内容显示
    tabContents.forEach(content => {
      content.classList.remove('active');
    });

    if (tabName === 'fonts') {
      document.getElementById('fontsTab').classList.add('active');
    } else if (tabName === 'wallpaper') {
      document.getElementById('wallpaperTab').classList.add('active');
    }
  });
});

// 加载内置字体
async function loadBuiltinFonts() {
  const fonts = await window.electronAPI.getBuiltinFonts();

  builtinFontsList.innerHTML = '';
  fonts.forEach(font => {
    const fontItem = document.createElement('div');
    fontItem.className = 'font-item';
    fontItem.innerHTML = `
      <div class="font-name">${font.name}</div>
      <div class="font-count">${font.files.length} 个文件</div>
    `;

    fontItem.addEventListener('click', () => {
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
}

// 选择自定义字体
selectCustomFontsBtn.addEventListener('click', async () => {
  const filePaths = await window.electronAPI.selectCustomFonts();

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
        const pathToRemove = e.target.dataset.path;
        customFonts = customFonts.filter(p => p !== pathToRemove);
        selectedFonts.delete(pathToRemove);
        fontItem.remove();
        updateInstallButton();
      });

      customFontsList.appendChild(fontItem);
    }
  });

  updateInstallButton();
});

// 更新安装按钮状态
function updateInstallButton() {
  installFontsBtn.disabled = selectedFonts.size === 0;
  installFontsBtn.textContent = selectedFonts.size > 0
    ? `安装选中的字体 (${selectedFonts.size})`
    : '安装选中的字体';
}

// 安装字体
installFontsBtn.addEventListener('click', async () => {
  if (selectedFonts.size === 0) return;

  installFontsBtn.disabled = true;
  installFontsBtn.innerHTML = '正在安装<span class="loading"></span>';
  showStatus(fontStatus, '正在安装字体...', 'info');

  try {
    const result = await window.electronAPI.installFonts(Array.from(selectedFonts));

    if (result.success) {
      showStatus(fontStatus, result.message, 'success');

      // 清空选择
      selectedFonts.clear();
      customFonts = [];
      customFontsList.innerHTML = '';
      document.querySelectorAll('.font-item.selected').forEach(item => {
        item.classList.remove('selected');
      });
      updateInstallButton();
    } else {
      showStatus(fontStatus, result.message, 'error');
    }
  } catch (error) {
    showStatus(fontStatus, `安装失败: ${error.message}`, 'error');
  } finally {
    installFontsBtn.disabled = false;
    installFontsBtn.textContent = '安装选中的字体';
  }
});

// 选择壁纸
selectWallpaperBtn.addEventListener('click', async () => {
  const imagePath = await window.electronAPI.selectWallpaper();

  if (imagePath) {
    selectedWallpaper = imagePath;

    // 显示预览
    const img = document.createElement('img');
    img.src = `file://${imagePath}`;
    wallpaperPreview.innerHTML = '';
    wallpaperPreview.appendChild(img);

    setWallpaperBtn.disabled = false;
  }
});

// 设置壁纸
setWallpaperBtn.addEventListener('click', async () => {
  if (!selectedWallpaper) return;

  setWallpaperBtn.disabled = true;
  setWallpaperBtn.innerHTML = '正在设置<span class="loading"></span>';
  showStatus(wallpaperStatus, '正在设置壁纸...', 'info');

  try {
    const result = await window.electronAPI.setWallpaper(selectedWallpaper);

    if (result.success) {
      showStatus(wallpaperStatus, result.message, 'success');
    } else {
      showStatus(wallpaperStatus, result.message, 'error');
    }
  } catch (error) {
    showStatus(wallpaperStatus, `设置失败: ${error.message}`, 'error');
  } finally {
    setWallpaperBtn.disabled = false;
    setWallpaperBtn.textContent = '设置为壁纸';
  }
});

// 恢复默认壁纸
restoreDefaultBtn.addEventListener('click', async () => {
  restoreDefaultBtn.disabled = true;
  restoreDefaultBtn.innerHTML = '正在恢复<span class="loading"></span>';
  showStatus(wallpaperStatus, '正在恢复默认壁纸...', 'info');

  try {
    const result = await window.electronAPI.restoreDefaultWallpaper();

    if (result.success) {
      showStatus(wallpaperStatus, result.message, 'success');
      wallpaperPreview.innerHTML = '<span>暂无预览</span>';
      selectedWallpaper = null;
      setWallpaperBtn.disabled = true;
    } else {
      showStatus(wallpaperStatus, result.message, 'error');
    }
  } catch (error) {
    showStatus(wallpaperStatus, `恢复失败: ${error.message}`, 'error');
  } finally {
    restoreDefaultBtn.disabled = false;
    restoreDefaultBtn.textContent = '恢复默认';
  }
});

// 回车键触发连接
document.getElementById('password').addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    connectBtn.click();
  }
});