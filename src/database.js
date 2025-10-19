require('dotenv').config();
const mysql = require('mysql2');

const database = {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'inventario',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    queueLimit: 0,
    connectionLimit: parseInt(process.env.DB_CONN_LIMIT || '10', 10)
};

// Use mysql2 promise wrapper which is modern and safer for async/await
const promisePool = mysql.createPool(database).promise();

// Test a connection from the pool
promisePool.getConnection().then(connection => {
    if (connection) connection.release();
    console.log('CONECTADO A LA BASE DE DATOS');
}).catch(err => {
    if (err && err.code === 'PROTOCOL_CONNECTION_LOST') {
        console.error('LA CONEXION CON LA BD FUE CERRADA');
    } else if (err && err.code === 'ER_CON_COUNT_ERROR') {
        console.error('LA BASE DE DATOS TIENE DEMASIADAS CONEXIONES');
    } else if (err && err.code === 'ECONNREFUSED') {
        console.error('LA CONEXION CON LA BASE DE DATOS FUE RECHAZADA, VERIFIQUE CREDENCIALES');
    } else {
        console.error('ERROR AL CONECTAR A LA BD:', err && err.message ? err.message : err);
    }
});

// Wrap query to return rows only to maintain compatibility with existing code
const originalQuery = promisePool.query.bind(promisePool);
promisePool.query = async function(sql, params) {
    let qParams = params;
    if (typeof params !== 'undefined' && !Array.isArray(params)) {
        qParams = [params];
    }
    const [rows] = await originalQuery(sql, qParams);
    return rows;
};

module.exports = promisePool;