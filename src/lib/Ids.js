const pool = require('../database');

const ids = {};

// Generate next sequential ID for solicitudes. Expects `last` to be an array of rows (may be empty).
ids.mkIdSol = async function(last) {
    var ID;
    if (!last || !Array.isArray(last) || last.length === 0) {
        ID = "SOL-00001";
        return ID;
    }
    last = last[0];
    const aux = last.Id_Solicitud || '';
    const array = aux.split("-");
    const prefix = array[0] || 'SOL';
    const numericPart = parseInt(array[1] || '0', 10) + 1;
    const padded = String(numericPart).padStart(5, '0');
    ID = `${prefix}-${padded}`;
    return ID;
};

// Generate next sequential ID for productos. Similar logic to mkIdSol.
ids.mkIdProd = async function(last) {
    var ID;
    if (!last || !Array.isArray(last) || last.length === 0) {
        ID = "PROD-00001";
        return ID;
    }
    last = last[0];
    const aux = last.Id_Producto || '';
    const array = aux.split("-");
    const prefix = array[0] || 'PROD';
    const numericPart = parseInt(array[1] || '0', 10) + 1;
    const padded = String(numericPart).padStart(5, '0');
    ID = `${prefix}-${padded}`;
    return ID;
};

// Simple random id generator used in one-off routes
ids.makeid = function(length) {
    var result = '';
    var characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    var charactersLength = characters.length;
    for (var i = 0; i < length; i++) {
        result += characters.charAt(Math.floor(Math.random() * charactersLength));
    }
    return result;
};

module.exports = ids;