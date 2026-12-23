
import type { typeCompany, typedbName } from "./base.js";

export interface LoginPayload {
  username: string;
  password: string;
  remember: boolean;
  companyId: typeCompany;
}

export interface ActiveSession {
  id: string;
  userId: number;
  companyId: typeCompany | null;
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
  companyId: typeCompany;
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
  companyId: typeCompany;
  sessionId: string; 
  dbName: typedbName;
}
 
export interface AuthenticatedUser {
  userId: number;
  username: string;
  companyId: typeCompany;
  sessionId: string;
  dbName: typedbName;
}

export interface LoginResult {
  companyId: typeCompany;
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
  companyId: typeCompany | null;
}

export interface RefreshTokenResult {
  companyId: typeCompany;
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