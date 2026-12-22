import { Request, Response } from "express";
import BaseController from "../baseController.js";
import { changeCompanySchema, loginSchema } from "../../schemas/auth.schema.js";
import AuthService from "../../service/AuthService.js";
import { env } from "../../config/env.js";
import type { LoginResult } from "../../types/auth.js";
import { AppError } from "../../utils/AppError.js";
import { baseService } from "../../service/BaseService.js";

class AuthController extends BaseController {
  private static instance: AuthController;
  private readonly NODE_ENV = env.NODE_ENV;

  private constructor() {
    super();
    this.login = this.login.bind(this);
    this.logout = this.logout.bind(this);
  }

  static getInstance(): AuthController {
    if (!AuthController.instance)
      AuthController.instance = new AuthController();
    return AuthController.instance;
  }

  async login(req: Request, res: Response): Promise<void> {
    try {
      const parsed = loginSchema.safeParse(req.body);

      if (!parsed.success) {
        this.validationError(res, parsed.error.flatten().fieldErrors);
        return;
      }
      const result = await AuthService.login(parsed.data);
      this.sendSession(res, "Login berhasil", result);
    } catch (error: unknown) {
      this.handleError(res, error);
    }
  }

  async logout(req: Request, res: Response): Promise<void> {
    try {
      const refreshToken = req.cookies?.integration_gateway_token as string | undefined;

      await AuthService.logout(refreshToken);

      res.clearCookie("integration_gateway_token", {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        path: "/api/v1/auth",
      });

      this.sendResponse(res, {
        message: "Logout berhasil",
        status: true,
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    }
  }

  refresh = async (req: Request, res: Response): Promise<void> => {
    try {
      const currentRefreshToken = req.cookies?.integration_gateway_token as string | undefined;

      const result = await AuthService.refresh(currentRefreshToken);

      this.sendSession(res, "Sesi berhasil diperbarui", result);
    } catch (error: unknown) {
      this.handleError(res, error);
    }
  };

  companyList = async (_req: Request, res: Response): Promise<void> => {
    try {
      const result = await baseService.companyList();
 
      this.sendResponse(res, {
        message: "Success",
        status: true,
        data: result
      });
    } catch (error: unknown) {
      this.handleError(res, error);
    }
  }
  
  changeCompany = async (req: Request, res: Response): Promise<void> => {
    try {
      const parsed = changeCompanySchema.safeParse(req.body);
      if (!parsed.success) {
        this.validationError(res, parsed.error.flatten().fieldErrors);
        return;
      }

      if (!req.auth) {
        throw new AppError("Sesi login tidak ditemukan. Silakan login kembali.", 401);
      }

      const result = await AuthService.refresh(req.cookies?.integration_gateway_token, {
        companyId: parsed.data.companyId,
        auth: req.auth,
      });
      this.sendSession(res, "Company berhasil diubah", result);
    } catch (error: unknown) {
      this.handleError(res, error);
    }
  };

  private sendSession(res: Response, message: string, result: LoginResult): void {
    const isProduction = this.NODE_ENV === "production";

    res.cookie("integration_gateway_token", result.refreshToken, {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "none" : "lax",
      path: "/api/v1/auth",
      maxAge: Math.max(0, result.refreshTokenExpiresAt.getTime() - Date.now()),
    });

    this.sendResponse(res, {
      message,
      status: true,
      data: {
        companyId: result.companyId,
        expiresIn: result.expiresIn,
        user: result.user,
        accessToken: result.accessToken,
      },
    });
  }
}

export default AuthController.getInstance(); 
