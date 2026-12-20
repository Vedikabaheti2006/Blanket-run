
export const validateRequiredFields = (data, fields) => {
    const missingFields = fields.filter(
        field => data[field] === undefined ||
                 data[field] === null ||
                 data[field] === ""
    );

    return {
        isValid: missingFields.length === 0,
        missingFields
    };
};

export const validatePositiveNumber = (value) => {
    return typeof value === "number" &&
           Number.isFinite(value) &&
           value > 0;
};

export const validateEnum = (value, allowedValues) => {
    return allowedValues.includes(value);
};
