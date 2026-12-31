// Each chat gets its own range so equal message ids cannot collide
// Place 0 is the main chat, the others follow the order of otherChats
export const chatRange = 2 ** 32;
