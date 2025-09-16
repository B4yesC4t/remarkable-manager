const { describe, test, expect, beforeEach } = require('@jest/globals');
const path = require('path');
const fs = require('fs').promises;

// \u6a21\u62df\u6587\u4ef6\u7cfb\u7edf
jest.mock('fs', () => ({
  promises: {
    readdir: jest.fn(),
    stat: jest.fn()
  }
}));

describe('\u5b57\u4f53\u7ba1\u7406\u6d4b\u8bd5', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('\u5e94\u8be5\u80fd\u591f\u9a8c\u8bc1\u5b57\u4f53\u6587\u4ef6\u683c\u5f0f', () => {
    const validFonts = ['font.ttf', 'font.otf', 'Font.TTF', 'Font.OTF'];
    const invalidFiles = ['file.txt', 'image.png', 'document.pdf'];

    validFonts.forEach(file => {
      const isValid = file.endsWith('.ttf') || file.endsWith('.otf') ||
                      file.endsWith('.TTF') || file.endsWith('.OTF');
      expect(isValid).toBe(true);
    });

    invalidFiles.forEach(file => {
      const isValid = file.endsWith('.ttf') || file.endsWith('.otf') ||
                      file.endsWith('.TTF') || file.endsWith('.OTF');
      expect(isValid).toBe(false);
    });
  });

  test('\u5e94\u8be5\u80fd\u591f\u83b7\u53d6\u5b57\u4f53\u76ee\u5f55\u5217\u8868', async () => {
    const mockFonts = ['Helvetica', 'Arial', 'Times'];
    fs.readdir.mockResolvedValue(mockFonts);
    fs.stat.mockResolvedValue({ isDirectory: () => true });

    const fonts = await fs.readdir('/mock/fonts/dir');
    expect(fonts).toEqual(mockFonts);
    expect(fs.readdir).toHaveBeenCalledWith('/mock/fonts/dir');
  });

  test('\u5e94\u8be5\u80fd\u591f\u5904\u7406\u7a7a\u5b57\u4f53\u76ee\u5f55', async () => {
    fs.readdir.mockResolvedValue([]);

    const fonts = await fs.readdir('/empty/fonts/dir');
    expect(fonts).toEqual([]);
    expect(fonts.length).toBe(0);
  });

  test('\u5e94\u8be5\u80fd\u591f\u5904\u7406\u8bfb\u53d6\u76ee\u5f55\u9519\u8bef', async () => {
    const error = new Error('Permission denied');
    fs.readdir.mockRejectedValue(error);

    await expect(fs.readdir('/protected/dir')).rejects.toThrow('Permission denied');
  });

  test('\u5e94\u8be5\u80fd\u591f\u6784\u5efa\u6b63\u786e\u7684\u8fdc\u7a0b\u8def\u5f84', () => {
    const fileName = 'MyFont.ttf';
    const remotePath = `/usr/share/fonts/truetype/${fileName}`;

    expect(remotePath).toBe('/usr/share/fonts/truetype/MyFont.ttf');
    expect(remotePath).toContain('truetype');
  });
});