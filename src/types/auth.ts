
import type { companyIdType } from "./base.js";

export interface LoginPayload {
  username: string;
  password: string;
  remember: boolean;
  companyId: companyIdType;
}

export interface ActiveSession {
  id: string;
  userId: number;
  companyId: companyIdType | null;
}

export interface IUser {
  id: number;
  fullname: string;
  username: string;
  password: string;
  isActive: boolean;
  avatar: string | null;
}

export interface IUserLocation {
  IdUser: number;
  location: number | null;
}

export interface ISessionUser { 
  id: string;
  userId: number;
  companyId: companyIdType;
  username: string;
  refreshTokenHash: string;
  userAgent: string | null;
  ipAddress: string | null;
  rememberMe: boolean;
  expiresAt: Date | string;
}

export interface AccessTokenPayload {
  sub: number;
  username: string;
  companyId: companyIdType;
  sessionId: string; 
}
 
export interface AuthenticatedUser {
  userId: number;
  username: string;
  companyId: companyIdType;
  sessionId: string;
}

export interface LoginResult {
  companyId: companyIdType;
  accessToken: string;
  refreshToken: string;
  expiresIn: number; 
  refreshTokenExpiresAt: Date; 
  user: {
    id: number;
    fullname: string;
    username: string; 
    avatar: string | null;
  };
}
 
export interface IActiveUserSession {
  id: string;
  userId: number;
  rememberMe: boolean;
  expiresAt: Date;
  companyId: companyIdType | null;
}

export interface RefreshTokenResult {
  companyId: companyIdType;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshTokenExpiresAt: Date;
  user: {
    id: number;
    fullname: string;
    username: string; 
    avatar: string | null
  };
}