import swaggerAutogen from 'swagger-autogen';

const doc = {
  info: {
    title: 'WMS Express API',
    description: 'Dokumentasi API untuk Warehouse Management System',
    version: '1.0.0',
  },
  host: 'localhost:3000', // Sesuaikan port server Anda
  schemes: ['http'],
};

const outputFile = './swagger-output.json';
const endpointsFiles = ['./src/app.ts']; // Arahkan ke file tempat route Express Anda dipasang

swaggerAutogen()(outputFile, endpointsFiles, doc);