import {
    createUser,
    getUserById,
    updateUser
} from "../repositories/users.js";

export async function registerUser(id, form) {
    return createUser(id, form);
}

export async function getUser(id) {
    const user = await getUserById(id);

    if (!user) {
        throw Object.assign(new Error("User not found"), {
            statusCode: 404
        });
    }

    return user;
}

export async function updateUserProfile(id, changes, expectedVersion) {
    return updateUser(id, changes, expectedVersion);
}