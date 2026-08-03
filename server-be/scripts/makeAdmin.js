// One-off script to promote a user to "Admin" role so they can see the
// Upload button and use /creator to upload movies.
//
// Usage (run from the server-be folder):
//   node scripts/makeAdmin.js someone@example.com
//
// Make sure you have already signed up with this email at least once
// before running this.

require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../user");

const email = process.argv[2];

if (!email) {
  console.error("Usage: node scripts/makeAdmin.js <email>");
  process.exit(1);
}

async function run() {
  await mongoose.connect(process.env.MONGODB_URI);

  const user = await User.findOneAndUpdate(
    { email },
    { role: "Admin" },
    { new: true }
  );

  if (!user) {
    console.error(`No user found with email: ${email}`);
  } else {
    console.log(`Success! ${user.email} is now an Admin.`);
    console.log("Log out and log back in on the frontend to see the Upload button.");
  }

  await mongoose.disconnect();
}

run().catch((error) => {
  console.error("Failed to update user:", error);
  process.exit(1);
});
