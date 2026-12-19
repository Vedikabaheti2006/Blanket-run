
const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS"
};

export const successResponse = (statusCode, message, data = null) => {
    return {
        statusCode,
        headers,
        body: JSON.stringify({
            success: true,
            message,
            data
        })
    };
};

export const errorResponse = (statusCode, message) => {
    return {
        statusCode,
        headers,
        body: JSON.stringify({
            success: false,
            message
        })
    };
};
