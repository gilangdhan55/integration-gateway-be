 
export function attachOnDisconnectHandler(dbInstance, createNewDb) {
  dbInstance.on("error", (err) => {
    console.error("[ERROR] Database connection lost:", err); 

    if (["ECONNRESET", "PROTOCOL_CONNECTION_LOST"].includes(err.code)) {
      console.log("Reconnecting to database..."); 
 
      dbInstance.destroy().then(() => {
        setTimeout(() => {
          dbInstance = createNewDb();
          attachOnDisconnectHandler(dbInstance, createNewDb);  
        }, 2000);
      });
    }
  });
    
}
