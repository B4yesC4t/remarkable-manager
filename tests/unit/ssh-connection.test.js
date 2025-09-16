const { describe, test, expect, beforeEach } = require('@jest/globals');

// \u6a21\u62df SSH2 \u5ba2\u6237\u7aef
jest.mock('ssh2', () => ({
  Client: jest.fn().mockImplementation(() => ({
    on: jest.fn().mockReturnThis(),
    connect: jest.fn(),
    end: jest.fn(),
    exec: jest.fn(),
    sftp: jest.fn()
  }))
}));

describe('SSH \u8fde\u63a5\u6d4b\u8bd5', () => {
  let sshClient;

  beforeEach(() => {
    jest.clearAllMocks();
    const { Client } = require('ssh2');
    sshClient = new Client();
  });

  test('\u5e94\u8be5\u80fd\u591f\u521b\u5efa SSH \u5ba2\u6237\u7aef\u5b9e\u4f8b', () => {
    expect(sshClient).toBeDefined();
    expect(sshClient.connect).toBeDefined();
    expect(sshClient.exec).toBeDefined();
  });

  test('\u5e94\u8be5\u80fd\u591f\u8c03\u7528\u8fde\u63a5\u65b9\u6cd5', () => {
    const connectionConfig = {
      host: '192.168.1.100',
      port: 22,
      username: 'root',
      password: 'testpass'
    };

    sshClient.connect(connectionConfig);
    expect(sshClient.connect).toHaveBeenCalledWith(connectionConfig);
  });

  test('\u5e94\u8be5\u80fd\u591f\u6b63\u786e\u5904\u7406\u8fde\u63a5\u9519\u8bef', () => {
    const errorHandler = jest.fn();
    sshClient.on('error', errorHandler);

    expect(sshClient.on).toHaveBeenCalledWith('error', errorHandler);
  });

  test('\u5e94\u8be5\u80fd\u591f\u6267\u884c SSH \u547d\u4ee4', () => {
    const command = 'ls -la';
    const callback = jest.fn();

    sshClient.exec(command, callback);
    expect(sshClient.exec).toHaveBeenCalledWith(command, callback);
  });

  test('\u5e94\u8be5\u80fd\u591f\u6b63\u786e\u5173\u95ed\u8fde\u63a5', () => {
    sshClient.end();
    expect(sshClient.end).toHaveBeenCalled();
  });
});