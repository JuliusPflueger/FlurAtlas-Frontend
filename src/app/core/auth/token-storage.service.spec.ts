import { TokenStorageService } from './token-storage.service';

describe('Token storage', () => {
  it('restores a session and clears its credentials', () => {
    const storage = new TokenStorageService();
    const previous = sessionStorage.getItem('fluratlas.refreshToken');
    try {
      const expiration = Math.floor(Date.now() / 1000) + 600;
      const accessToken = `header.${btoa(JSON.stringify({ exp: expiration }))}.signature`;
      storage.saveAuthResponse({
        accessToken, refreshToken: 'test-refresh', expiresIn: 600, refreshTokenExpiresAt: '',
        user: { id: 1, username: 'test', email: 'test@example.test' }
      });
      const restored = new TokenStorageService();
      expect(restored.isAccessTokenExpired()).toBeFalse();
      expect(restored.getUser()?.username).toBe('test');
      expect(restored.getRefreshToken()).toBe('test-refresh');
      restored.clear();
      expect(storage.getUser()).toBeNull();
      expect(storage.getAccessToken()).toBeNull();
    } finally {
      storage.clear();
      if (previous !== null) sessionStorage.setItem('fluratlas.refreshToken', previous);
    }
  });
});
