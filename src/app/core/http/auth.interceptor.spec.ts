import { HTTP_INTERCEPTORS, HttpClient } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { TokenStorageService } from '../auth/token-storage.service';
import { AuthInterceptor } from './auth.interceptor';

describe('Authenticated label requests', () => {
  let http: HttpClient;
  let requests: HttpTestingController;
  let tokens: jasmine.SpyObj<TokenStorageService>;
  let auth: jasmine.SpyObj<AuthService>;

  beforeEach(() => {
    tokens = jasmine.createSpyObj('TokenStorageService', ['getAccessToken', 'getRefreshToken', 'isAccessTokenExpired']);
    tokens.getAccessToken.and.returnValue('access-token');
    tokens.getRefreshToken.and.returnValue('refresh-token');
    tokens.isAccessTokenExpired.and.returnValue(false);
    auth = jasmine.createSpyObj('AuthService', ['refresh']);
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: TokenStorageService, useValue: tokens },
        { provide: AuthService, useValue: auth },
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true }
      ]
    });
    http = TestBed.inject(HttpClient);
    requests = TestBed.inject(HttpTestingController);
  });

  afterEach(() => requests.verify());

  for (const [method, url] of [
    ['GET', '/api/labels'], ['POST', '/api/labels'],
    ['PATCH', '/api/labels/1'], ['DELETE', '/api/labels/1?version=0']
  ]) {
    it(`authenticates ${method} ${url}`, () => {
      http.request(method, url).subscribe();
      const request = requests.expectOne(url);
      expect(request.request.headers.get('Authorization')).toBe('Bearer access-token');
      request.flush([]);
    });
  }

  it('refreshes an expired session before loading labels', async () => {
    tokens.isAccessTokenExpired.and.returnValue(true);
    auth.refresh.and.returnValue(Promise.resolve('renewed-token'));
    http.get('/api/labels').subscribe();
    requests.expectNone('/api/labels');
    await Promise.resolve();
    const request = requests.expectOne('/api/labels');
    expect(auth.refresh).toHaveBeenCalledTimes(1);
    expect(request.request.headers.get('Authorization')).toBe('Bearer renewed-token');
    request.flush([]);
  });

  it('keeps credentials away from external URLs and similar public paths', () => {
    for (const url of ['https://example.test/api/labels', '/api/labels-public']) {
      http.get(url).subscribe();
      const request = requests.expectOne(url);
      expect(request.request.headers.has('Authorization')).toBeFalse();
      request.flush([]);
    }
  });
});
