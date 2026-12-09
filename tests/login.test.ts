import { describe, expect, it } from 'vitest';
import { loginEmail, loginProblem, loginShown, normLogin } from '../src/lib/login';

describe('device login', () => {
  it('mobile numbers keep the last 10 digits', () => {
    expect(normLogin('+91 98250-12345')).toBe('9825012345');
    expect(normLogin('98250 12345')).toBe('9825012345');
  });
  it('user names are simple', () => { expect(normLogin(' Laser Phone 1 ')).toBe('laser-phone-1'); });
  it('maps to a hidden email and back', () => {
    expect(loginEmail('Laser Phone 1')).toBe('laser-phone-1@pearl-cvd.local');
    expect(loginShown('laser-phone-1@pearl-cvd.local')).toBe('laser-phone-1');
    expect(loginShown('old@pearl.com')).toBe('old@pearl.com');
    expect(loginEmail('Old@Pearl.com')).toBe('old@pearl.com');
  });
  it('checks', () => {
    expect(loginProblem('12345')).toMatch(/10 digits/);
    expect(loginProblem('ab')).toMatch(/3/);
    expect(loginProblem('9825012345')).toBeNull();
  });
});
