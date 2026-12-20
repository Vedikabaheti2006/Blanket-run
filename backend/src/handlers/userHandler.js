import * as userService from "../services/userService.js";

const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS"
};

function response(statusCode, data) {
    return { statusCode, headers, body: JSON.stringify(data) };
}

function getActorId(event) {
    const id = event.requestContext?.authorizer?.jwt?.claims?.sub;

    if (!id) {
        throw Object.assign(new Error("Unauthorized"), {
            statusCode: 401
        });
    }

    return id;
}

function getBody(event) {
    return JSON.parse(event.body || "{}");
}

export async function userHandler(event) {
    try {
        const method = event.requestContext?.http?.method || event.httpMethod;
        const path = event.rawPath || event.path || "";
        const id = getActorId(event);

        if (method === "OPTIONS") {
            return response(200, { success: true });
        }

        if (method === "POST" && path.endsWith("/users")) {
            const result = await userService.registerUser(id, getBody(event));
            return response(201, { success: true, data: result });
        }

        if (method === "GET" && (path.endsWith("/users/me") || path.endsWith("/users"))) {
            const result = await userService.getUser(id);
            return response(200, { success: true, data: result });
        }

        if (method === "PATCH" && (path.endsWith("/users/me") || path.endsWith("/users"))) {
            const input = getBody(event);

            const result = await userService.updateUserProfile(
                id,
                input.changes || input,
                input.expectedVersion
            );

            return response(200, { success: true, data: result });
        }

        return response(404, {
            success: false,
            message: "User route not found"
        });

    } catch (error) {
        console.error("User handler error:", error);

        return response(error.statusCode || 500, {
            success: false,
            message: error.message || "Internal server error"
        });
    }
}