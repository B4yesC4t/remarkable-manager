const { _electron: electron } = require('playwright');
const path = require('path');
const fs = require('fs');

// 测试配置
const TEST_CONFIG = {
  ip: '10.11.99.1',
  username: 'root',
  password: 'aww3fAQNpF',
  timeout: 30000
};

// 控制台日志收集器
class ConsoleLogger {
  constructor() {
    this.logs = [];
    this.errors = [];
    this.warnings = [];
  }

  addLog(type, text, location) {
    const logEntry = {
      type,
      text,
      location,
      timestamp: new Date().toISOString()
    };

    this.logs.push(logEntry);

    switch(type) {
      case 'error':
        this.errors.push(logEntry);
        console.log('🔴 ERROR:', text);
        break;
      case 'warning':
        this.warnings.push(logEntry);
        console.log('🟡 WARNING:', text);
        break;
      case 'log':
        console.log('🔵 LOG:', text);
        break;
    }
  }

  printSummary() {
    console.log('\n========== 控制台日志总结 ==========');
    console.log(`总计: ${this.logs.length} 条日志`);
    console.log(`错误: ${this.errors.length} 条`);
    console.log(`警告: ${this.warnings.length} 条`);

    if (this.errors.length > 0) {
      console.log('\n❌ 错误详情:');
      this.errors.forEach((err, index) => {
        console.log(`  ${index + 1}. ${err.text}`);
        if (err.location) {
          console.log(`     位置: ${err.location}`);
        }
      });
    }

    if (this.warnings.length > 0) {
      console.log('\n⚠️ 警告详情:');
      this.warnings.forEach((warn, index) => {
        console.log(`  ${index + 1}. ${warn.text}`);
      });
    }
  }
}

// 主测试函数
async function testElectronApp() {
  const logger = new ConsoleLogger();
  let app;
  let window;

  try {
    console.log('🚀 启动 Electron 应用测试...\n');

    // 启动 Electron 应用
    const appPath = path.join(__dirname, '../../');
    console.log(`📍 应用路径: ${appPath}`);

    app = await electron.launch({
      args: [appPath],
      timeout: TEST_CONFIG.timeout
    });

    // 等待主窗口
    window = await app.firstWindow();
    console.log('✅ 应用启动成功\n');

    // 监听控制台消息
    window.on('console', msg => {
      logger.addLog(msg.type(), msg.text(), msg.location()?.url);
    });

    // 监听页面错误
    window.on('pageerror', error => {
      logger.addLog('error', error.message, error.stack);
    });

    // 等待页面加载
    await window.waitForLoadState('domcontentloaded');
    console.log('✅ 页面加载完成\n');

    // 测试1: 检查连接页面元素
    console.log('📝 测试1: 检查连接页面元素');

    const deviceIpInput = await window.locator('#deviceIp');
    const usernameInput = await window.locator('#username');
    const passwordInput = await window.locator('#password');
    const connectBtn = await window.locator('#connectBtn');

    const elementsExist =
      await deviceIpInput.isVisible() &&
      await usernameInput.isVisible() &&
      await passwordInput.isVisible() &&
      await connectBtn.isVisible();

    if (elementsExist) {
      console.log('  ✅ 所有连接页面元素都存在\n');
    } else {
      console.log('  ❌ 某些连接页面元素缺失\n');
    }

    // 测试2: 填写连接信息
    console.log('📝 测试2: 填写连接信息');

    await deviceIpInput.fill(TEST_CONFIG.ip);
    console.log(`  ✓ 输入IP: ${TEST_CONFIG.ip}`);

    await usernameInput.clear();
    await usernameInput.fill(TEST_CONFIG.username);
    console.log(`  ✓ 输入用户名: ${TEST_CONFIG.username}`);

    await passwordInput.fill(TEST_CONFIG.password);
    console.log('  ✓ 输入密码: ****\n');

    // 截图 - 填写信息后
    await window.screenshot({
      path: 'test-screenshots/connection-form-filled.png',
      fullPage: true
    });
    console.log('📸 已保存截图: connection-form-filled.png\n');

    // 测试3: 点击连接按钮
    console.log('📝 测试3: 测试连接功能');
    console.log('  ⏳ 点击连接按钮...');

    await connectBtn.click();

    // 等待连接结果（最多20秒）
    let connectionSuccess = false;
    try {
      // 先等待一会儿让连接开始
      await window.waitForTimeout(2000);

      // 检查是否已经跳转到主页面（连接成功的标志）
      const mainPage = await window.locator('#mainPage');
      const isMainPageActive = await mainPage.evaluate(el => el.classList.contains('active'));

      if (isMainPageActive) {
        connectionSuccess = true;
        console.log('  ✅ 连接成功，已跳转到主页面\n');
      } else {
        // 等待状态消息
        await window.waitForSelector('.status-message.show', {
          timeout: 18000
        });

        const statusMessage = await window.locator('#connectionStatus');
        const statusText = await statusMessage.textContent();
        const statusClasses = await statusMessage.getAttribute('class');

        if (statusClasses?.includes('success')) {
          connectionSuccess = true;
          console.log(`  ✅ 连接成功: ${statusText}\n`);
          // 等待页面跳转
          await window.waitForSelector('#mainPage.active', { timeout: 5000 });
        } else if (statusClasses?.includes('error')) {
          console.log(`  ❌ 连接失败: ${statusText}`);
          console.log('  提示: 请检查设备IP和密码是否正确\n');
        } else {
          console.log(`  ⚠️ 未知状态: ${statusText}\n`);
        }
      }

      // 如果连接成功，测试主页面功能
      if (connectionSuccess) {
        // 测试4: 检查主页面功能
        console.log('📝 测试4: 检查主页面功能');

        // 检查标签页
        const fontsTab = await window.locator('[data-tab="fonts"]');
        const wallpaperTab = await window.locator('[data-tab="wallpaper"]');

        if (await fontsTab.isVisible() && await wallpaperTab.isVisible()) {
          console.log('  ✅ 标签页显示正常');
        }

        // 测试字体功能
        await fontsTab.click();
        const fontsList = await window.locator('#builtinFontsList');
        const fontsExist = await fontsList.isVisible();
        console.log(`  ${fontsExist ? '✅' : '❌'} 字体列表${fontsExist ? '显示正常' : '未显示'}`);

        // 测试壁纸功能
        await wallpaperTab.click();
        const wallpaperPreview = await window.locator('#wallpaperPreview');
        const wallpaperExist = await wallpaperPreview.isVisible();
        console.log(`  ${wallpaperExist ? '✅' : '❌'} 壁纸预览区${wallpaperExist ? '显示正常' : '未显示'}\n`);

        // 最终截图
        await window.screenshot({
          path: 'test-screenshots/main-page.png',
          fullPage: true
        });
        console.log('📸 已保存截图: main-page.png\n');
      }

    } catch (error) {
      console.log('  ❌ 连接超时或失败');
      console.log(`  错误: ${error.message}\n`);
    }

    // 测试5: 检查控制台错误
    console.log('📝 测试5: 检查控制台错误');
    if (logger.errors.length === 0) {
      console.log('  ✅ 没有控制台错误\n');
    } else {
      console.log(`  ❌ 发现 ${logger.errors.length} 个控制台错误\n`);
    }

    // 打印日志总结
    logger.printSummary();

    // 测试总结
    console.log('\n========== 测试总结 ==========');
    const hasErrors = logger.errors.length > 0;
    const testResult = hasErrors ? '❌ 测试失败' : '✅ 测试通过';
    console.log(testResult);

    if (!hasErrors) {
      console.log('\n🎉 所有功能测试通过！应用可以正常使用。');
    } else {
      console.log('\n⚠️ 发现错误，请修复后重新测试。');
    }

  } catch (error) {
    console.error('💥 测试过程中发生错误:', error);
    throw error;
  } finally {
    // 关闭应用
    if (app) {
      await app.close();
      console.log('\n👋 应用已关闭');
    }
  }
}

// 创建截图目录
function ensureScreenshotDir() {
  const dir = path.join(__dirname, '../../test-screenshots');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

// 运行测试
async function runTest() {
  try {
    ensureScreenshotDir();
    await testElectronApp();
  } catch (error) {
    console.error('测试失败:', error);
    process.exit(1);
  }
}

// 如果直接运行此文件
if (require.main === module) {
  runTest();
}

module.exports = { testElectronApp };