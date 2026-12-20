
"use strict";

const PILOT_ID = "1462573000281322";

function accounts(env = process.env) {
    const result = {
        pilot: {
            id: PILOT_ID,
            token: env.WHATSAPP_ACCESS_TOKEN,
            enabled:
                env.WHATSAPP_HQ_PILOT === "true" &&
                env.WHATSAPP_PHONE_NUMBER_ID === PILOT_ID
        }
    };

    const seen = new Set([PILOT_ID]);

    for (const [key, prefix] of [
        ["sp", "WHATSAPP_SP"],
        ["soto", "WHATSAPP_SOTO"]
    ]) {
        const id = env[prefix + "_PHONE_ID"];

        const valid =
            typeof id === "string" &&
            /^\d{5,30}$/.test(id) &&
            !seen.has(id);

        if (valid) seen.add(id);

        const recipient = env[prefix + "_HQ_TEST_RECIPIENT"];
        const token = env[prefix + "_ACCESS_TOKEN"];

        const liveSend =
            env[prefix + "_HQ_LIVE_SEND"] === "true";

        const validTestRecipient =
            typeof recipient === "string" &&
            /^[1-9][0-9]{6,14}$/.test(recipient);

        const enabled =
            valid &&
            typeof token === "string" &&
            Boolean(token.trim()) &&
            (liveSend || validTestRecipient);

        result[key] = {
            id: valid ? id : null,
            token: enabled ? token : null,
            enabled: Boolean(enabled),
            recipient,
            liveSend
        };
    }

    return result;
}

function pilotRoute(account, env = process.env) {
    if (account !== undefined && account !== "pilot") {
        return null;
    }

    const route = accounts(env).pilot;
    return route.enabled ? route : null;
}

function controlledReplyRoute(account, env = process.env) {
    if (account === undefined || account === "pilot") {
        return pilotRoute(account, env);
    }

    if (account !== "sp" && account !== "soto") {
        return null;
    }

    const route = accounts(env)[account];
    return route.enabled ? route : null;
}

module.exports = {
    accounts,
    pilotRoute,
    controlledReplyRoute,
    PILOT_ID
};
