interface HelpTopic {
  matches: (question: string) => boolean;
  response: string;
}

const has = (question: string, pattern: RegExp) => pattern.test(question);

// Task-specific guidance takes precedence over broad feature keywords.
// Keep these instructions aligned with the actual page labels and controls.
const helpTopics: HelpTopic[] = [
  {
    matches: q => has(q, /\b(delete|remove|close|cancel|deactivate|erase)\b/) &&
      has(q, /\b(account|membership|profile)\b/),
    response: "To permanently delete your MyKliq account:\n1. Open Settings using the gear icon. Enter your 4-digit PIN if prompted.\n2. Scroll to Account Management and tap Delete Account.\n3. Read the warning and tap Yes, Continue.\n4. Enter your 4-digit PIN and tap Verify PIN.\n5. Only if you are sure, tap Delete Forever at Final Confirmation.\n\nDeletion is permanent and cannot be undone. You can tap Cancel before confirming. Removing the app from your phone does not delete your account. I can explain the steps, but cannot delete it for you. Never type your PIN, password, or security answers into this chat."
  },
  {
    matches: q => has(q, /\b(forgot|forgotten|lost|reset|recover|remember|locked out)\b/) &&
      has(q, /\b(pin|security answer|security answers|security question|security questions)\b/),
    response: "For a forgotten PIN or security answer, use Contact Us in the footer to ask support for help. If you can still access your account, review Profile → Profile Settings → Security for the available security-information controls. I cannot retrieve your PIN or answers, verify your identity, or bypass security checks. Never send passwords, PINs, or security answers in this chat or a support message."
  },
  {
    matches: q => has(q, /\b(forgot|forgotten|remember|reset|recover|lost|locked out|cannot log in|cant log in|cannot sign in|cant sign in)\b/) &&
      has(q, /\b(password|account|login|log in|sign in)\b/),
    response: "To recover your password:\n1. From the login screen, tap Forgot Password.\n2. Enter the phone number associated with your account.\n3. Answer your three security questions.\n4. Enter your security PIN.\n5. Choose and confirm a new password, then return to log in.\n\nThis recovery flow uses your security information, not an SMS code. If you cannot complete it, open Contact Us from the footer. Do not send your password, PIN, or security answers to this chat."
  },
  {
    matches: q => has(q, /\b(change|update|set)\b/) && has(q, /\bpassword\b/),
    response: "To change your password while signed in:\n1. Open your Profile.\n2. Open Profile Settings and select Security.\n3. In Change Password, enter your current password, new password, and confirmation.\n4. Use the form's save/change button.\n\nIf you do not know the current password, use Forgot Password from the login screen instead. Never enter any password into this chat."
  },
  {
    matches: q => has(q, /\b(log out|logout|sign out|signout)\b/),
    response: "To log out, open Settings using the gear icon, scroll to Account Management, and tap Logout. This signs you out and returns you to the landing page; it does not delete your account. You can log back in later."
  },
  {
    matches: q => has(q, /\b(invite|invitation|join|code|connect|konnect|find|search|add|meet|make)\b/) &&
      has(q, /\b(friend|friends|people|person|members|kliq|code|someone|invite)\b/),
    response: "To find and connect with friends, open MyKliq (the friend-pyramid page):\n\n• Already have a friend's invite code? Tap Join a Kliq, enter their code, and confirm Join Kliq. Codes are not case-sensitive.\n• Want to invite someone? Find Your Invite Message on MyKliq, copy/share it, and send it to them. They can use your code after creating an account.\n• See Konnect Opportunities? These are suggested connections through your existing kliq. Tap Konnect to Kliq on the person you want to add.\n\nEach kliq supports up to 28 friends. Joining depends on available space and whether the kliq is open; a previously removed member may need approval. You cannot join your own kliq, and existing members do not need to join again."
  },
  {
    matches: q => has(q, /\b(message|messages|chat|conversation|dm)\b/) &&
      has(q, /\b(start|send|new|write|contact|someone|friend|friends|person)\b/),
    response: "To start a private conversation:\n1. Open Incognito Messages from the navigation bar.\n2. Tap New Conversation.\n3. Search or browse your kliq members and select the person by name/photo.\n4. Write your message and tap Send.\n\nYou can also open a member's profile and tap Message. Selecting a person does not send anything until you tap Send. Incognito messages are temporary and automatically expire after 3 days; do not use them as permanent storage."
  },
  {
    matches: q => has(q, /\b(reorder|rearrange|arrange|rank|ranking|pyramid)\b/) &&
      has(q, /\b(change|move|update|manual|manually|reorder|rearrange|arrange|rank|ranking)\b/),
    response: "To manually rearrange your friends, open MyKliq and tap Update Pyramid. Adjust the order using the controls shown, then tap Save to keep the changes or Cancel to discard them. Smart Ranking is still available on both mobile and desktop if you prefer its suggested order. Post Pyramid shares a picture of your pyramid; it is not the reorder control."
  },
  {
    matches: q => has(q, /\b(change|update|upload|edit|replace)\b/) &&
      has(q, /\b(profile picture|profile photo|avatar|wallpaper|cover photo)\b/),
    response: "To change your profile picture or profile background, open Profile and use the photo/edit controls for the image you want to replace. Choose your image and save. If a retry prompt appears, tap Try Again. Your profile background is separate from the app-wide background, which you change on Themes."
  },
  {
    matches: q => has(q, /\b(interests|hobbies|lifestyle|entertainment|bio)\b/) &&
      has(q, /\b(add|edit|change|update|find|where|set)\b/),
    response: "Open Profile → Profile Settings to add or update your interests and personal details. Choose the relevant tab, such as Lifestyle or Entertainment, make your selections, and save. You do not need to create a new account to add interests after signup."
  },
  {
    matches: q => has(q, /\b(report|flag)\b/) &&
      has(q, /\b(post|comment|content|abuse|harassment|someone|user|person)\b/),
    response: "To report a post or comment, tap the flag icon beside that specific item, choose the reason, add any requested details, and submit. Posts and comments have their own report controls, so report the actual item causing concern. Reporting sends it for review; it does not automatically delete it. Use Contact Us in the footer if you need additional help."
  },
  {
    matches: q => has(q, /\b(unblock|blocked users|blocked people)\b/),
    response: "To unblock someone, open Settings and find Blocked Users. Locate the person's name and tap Unblock. Unblocking does not automatically send them a message or invite."
  },
  {
    matches: q => has(q, /\b(contact|support|help|problem|bug|broken|not working)\b/) &&
      !has(q, /\b(post|poll|event|friend|password|picture|video|theme|notification)\b/),
    response: "For help from the MyKliq team, tap Contact Us in the footer. Describe what you were trying to do, what happened, and whether you are using iPhone, Android, or desktop. Include the page or feature involved. Never include your password, security PIN, or security answers. This chatbot offers instructions; it cannot access or change your account."
  },
  {
    matches: q => has(q, /\b(language|translate|translation|spanish|english)\b/),
    response: "To change the app's interface language, open Settings → Language Settings and select your preferred language. This changes supported MyKliq interface labels; it does not automatically translate everything members type in posts or comments, or text inside photos, memes, and videos."
  },
];

export function normalizeHelpQuestion(question: string): string {
  return question.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

export function findTaskHelp(question: string): string | undefined {
  const normalized = normalizeHelpQuestion(question);
  return helpTopics.find(topic => topic.matches(normalized))?.response;
}

export function matchesHelpKeyword(question: string, keyword: string): boolean {
  const normalizedKeyword = normalizeHelpQuestion(keyword);
  return normalizedKeyword.length > 0 &&
    ` ${question} `.includes(` ${normalizedKeyword} `);
}
