 
import knex from "knex"; 
import { attachOnDisconnectHandler } from "../utils/dbReconnect.js";
import {env} from "./env.js";

const { DB_SERVER, DB_PORT, DB_DATABASE, DB_USER, DB_PASSWORD, DB_ENCRYPT } = env;

const createDb = () => knex({
  client: "mssql",
  connection: {
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_DATABASE,
    server: DB_SERVER,
    requestTimeout: 120000,
    port: Number(DB_PORT || "1433"),
    options: {
      encrypt: DB_ENCRYPT === "true",
      trustServerCertificate: true, 
      useUTC: false,
    }
  }, 
  pool: { 
    min: 2, 
    max: 10,  
    acquireTimeoutMillis: 30000, 
    idleTimeoutMillis: 120000,
  }
});

export const db = createDb();

attachOnDisconnectHandler(db, createDb);