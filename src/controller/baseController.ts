import { Response } from 'express';
import { getErrorDetails, getErrorMessage } from '../helper/app-helper.js';
import logger from '../config/logger.js';
import { AppError } from '../utils/AppError.js';

type AppErrorResponse = {
    message: string;
    statusCode: number;
};

class BaseController { 
    protected validationError(
        res: Response,
        errors: Record<string, unknown>,
    ): void {
        res.status(422).json({
            status: false,
            message: 'Data tidak valid',
            data: null,
            errors,
        });
    }

    protected handleError(res: Response, error: unknown): void {
        logger.error(getErrorDetails(error));
        const { message, statusCode } = this.resolveError(error); 
        this.sendError(res, message, statusCode);
    }

    protected sendResponse(res: Response, data: any) : void {
        res.status(200).json(data);
    }
    
    // Menyediakan metode standar untuk mengirim response error
    protected sendError(
        res: Response,
        error: string | string[] | object,
        statusCode: number = 400,
        data: any = [],
    ) {
        const response: any = { message: error, status: false };
      
        if (data && data.length !== 0) {
          response.data = data;
        }
         
        res.status(statusCode).json(response);
    } 


    protected sendView(res: Response, data: any, view: string) : void {
        res.render(view, {...data, layout: false});  
    }
  
    protected resolveError(error: unknown): AppErrorResponse {
        if (error instanceof AppError) {
            return {
            message: error.message,
            statusCode: error.statusCode,
            }
        }
        const message = getErrorMessage(error).toLowerCase();

        const errorMap: Array<{
            match: (message: string) => boolean;
            response: AppErrorResponse;
        }> = [
            {
                match: (msg) => msg.includes("overflowed an int column"),
                response: {
                    message: "Nomor PO tidak valid",
                    statusCode: 400,
                },
            },
            {
                match: (msg) => msg.includes("timeout"),
                response: {
                    message: "Koneksi ke SAP timeout",
                    statusCode: 504,
                },
            },
        ];

        const matchedError = errorMap.find((item) => item.match(message));

        return (
            matchedError?.response ?? {
                message: "Terjadi kesalahan pada server",
                statusCode: 500,
            }
        );
    }
}

export default BaseController;