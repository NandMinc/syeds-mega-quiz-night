/** Something the person did that can't be done. The message is shown to them. */
export const problem = (message, status = 400) => Object.assign(new Error(message), { status, expected: true });
