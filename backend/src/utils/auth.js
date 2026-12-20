
export const getActor = (event) => {
    const claims = event.requestContext?.authorizer?.jwt?.claims;

    if (!claims || !claims.sub) {
        const error = new Error("Authentication required");
        error.statusCode = 401;
        throw error;
    }

    return {
        actorId: claims.sub,
        role: claims["custom:role"] || claims.role || claims.accountType || null,
        email: claims.email || null
    };
};

export const requireRole = (actor, allowedRoles) => {
    if (!actor || !actor.actorId) {
        const error = new Error("Authentication required");
        error.statusCode = 401;
        throw error;
    }

    if (!actor.role || !allowedRoles.includes(actor.role.toUpperCase())) {
        const error = new Error("You are not authorized to perform this action");
        error.statusCode = 403;
        throw error;
    }

    return actor;
};

export const requireActor = (actor) => {
    if (!actor || !actor.actorId) {
        const error = new Error("Authentication required");
        error.statusCode = 401;
        throw error;
    }

    return actor;
};
