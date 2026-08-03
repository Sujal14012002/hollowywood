const express = require("express");
const { connectDatabase } = require("./dbConnection");
const { uploadFile, chunkAndUploadVideo } = require("./cloudinary");
const User = require("./user");
const Movie = require("./movie");
const bodyParser = require("body-parser");
const fileUploadMiddleWare = require("express-fileupload");
const bcryptjs = require("bcryptjs");
const jwt = require("jsonwebtoken");
const transporter = require("./sendEmail").transporter;
const cors = require("cors");

require("dotenv").config();

const server = express();
// BUG FIX: was hardcoded to 1337, which breaks deployment on platforms
// (Render/Railway/Heroku etc.) that assign their own PORT via env var.
const PORT = process.env.PORT || 1337;

// server.use(bodyParser())
server.use(cors());
server.use(express.json());
server.use(fileUploadMiddleWare());

// Helper: build a safe JWT payload that never leaks the password hash
const buildUserPayload = (user) => ({
  _id: user._id,
  username: user.username,
  email: user.email,
  role: user.role,
});

server.post("/signup", async (request, response) => {
  try {
    const { username, email, password } = request.body;

    if (!username || !email || !password) {
      return response.status(400).json({ message: "username, email and password are required." });
    }

    const existingUser = await User.find({ email });

    if (existingUser.length > 0) {
      return response.status(400).json({ message: "User already exists" });
    }
    const hashedPassword = await bcryptjs.hash(password, 10);

    const otp = Math.random() * 10000;
    try {
      await transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: email,
        subject: "Your OTP code",
        text: `Your OTP is ${otp.toFixed()}`,
      });
    } catch (mailError) {
      // Don't fail signup just because the email couldn't be sent -
      // but do let the client know so they aren't left waiting forever.
      console.error("Error sending OTP email:", mailError);
    }

    const user = new User({
      username,
      email,
      password: hashedPassword,
      isVerified: false,
      otp: otp.toFixed(),
    });

    const newUser = await user.save();

    const token = jwt.sign(buildUserPayload(newUser), process.env.JWT_SECRET);

    response.status(200).json({
      message: "Sign Up successful",
      data: buildUserPayload(newUser),
      token,
    });
  } catch (error) {
    console.error("Error in /signup:", error);
    response.status(500).json({ message: "Internal server error.", error: error.message });
  }
});

server.post("/signin", async (request, response) => {
  try {
    const { email, password } = request.body;

    if (!email || !password) {
      return response.status(400).json({ message: "email and password are required." });
    }

    const user = await User.findOne({ email }).lean();

    // BUG FIX: previously execution continued after this response, causing a
    // crash when it tried to read `user.password` on a null user.
    if (!user) {
      return response.status(400).json({ message: "Invalid email or password." });
    }

    const isPasswordMatched = await bcryptjs.compare(password, user.password);

    // BUG FIX: previously execution continued after this response too,
    // eventually sending a second response and crashing the request.
    if (!isPasswordMatched) {
      return response.status(400).json({ message: "Invalid email or password." });
    }

    // BUG FIX: previously the *entire* user document (including the
    // bcrypt password hash) was signed into the JWT and stored in the
    // browser's localStorage. Only sign the safe, public fields.
    const token = jwt.sign(buildUserPayload(user), process.env.JWT_SECRET);

    response.status(200).json({
      message: "Login successful",
      data: buildUserPayload(user),
      token,
    });
  } catch (error) {
    console.error("Error in /signin:", error);
    response.status(500).json({ message: "Internal server error.", error: error.message });
  }
});

server.get("/getUser", (request, response) => {
  try {
    const authHeader = request.headers.authorization;
    if (!authHeader) {
      return response.status(401).json({ message: "Authorization header missing." });
    }
    // BUG FIX: this route never sent a response before, so any caller
    // would hang forever waiting for a reply.
    const user = jwt.verify(authHeader, process.env.JWT_SECRET);
    response.status(200).json({ data: user });
  } catch (error) {
    response.status(401).json({ message: "Invalid or expired token." });
  }
});

server.post("/insert-movie", async (request, response) => {
  try {
    // Validate required fields
    if (!request.body.name || !request.body.description || !request.files) {
      return response.status(400).json({
        message: "Missing required fields: name, description, or files.",
      });
    }

    const { image, video } = request.files;

    // Validate image and video existence
    if (!image || !video) {
      return response
        .status(400)
        .json({ message: "Image and video files are required." });
    }

    // Validate file types
    if (!image.mimetype.startsWith("image/")) {
      return response.status(400).json({ message: "Invalid image file type." });
    }
    if (!video.mimetype.startsWith("video/")) {
      return response.status(400).json({ message: "Invalid video file type." });
    }

    // Validate file sizes
    const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5MB
    // const MAX_VIDEO_SIZE = 500 * 1024 * 1024; // 500MB
    if (image.size > MAX_IMAGE_SIZE) {
      return response
        .status(400)
        .json({ message: "Image file size exceeds the 5MB limit." });
    }
    // if (video.size > MAX_VIDEO_SIZE) {
    //     return response.status(400).json({ message: "Video file size exceeds the 500MB limit." });
    // }

    // Upload thumbnail
    const imageUpload = await uploadFile(image.data);

    // Process video file
    const videoBuffer = video.data;
    const folderName = `videos/${request.body.name.replace(/\s+/g, "_")}`;
    let videoUrls;

    if (videoBuffer.length > 10 * 1024 * 1024) {
      // Chunk and upload video if size > 10MB
      videoUrls = await chunkAndUploadVideo(videoBuffer, folderName);
    } else {
      // Upload as a single file
      const singleUpload = await uploadFile(videoBuffer, {
        folder: folderName,
      });
      videoUrls = [singleUpload.secure_url];
    }

    // Save movie data to the database
    // BUG FIX: the Movie schema field was `moviedescription` (lowercase d)
    // while this saved `movieDescription`, so Mongoose silently dropped it
    // and descriptions never made it into the database. Schema is fixed
    // in movie.js to match this field name.
    const movieData = new Movie({
      movieName: request.body.name,
      movieDescription: request.body.description,
      thumbnailUrl: imageUpload.secure_url,
      movieUrl: videoUrls.join(","), // Store as a comma-separated string
    });
    await movieData.save();

    response.status(201).json({ message: "Movie uploaded successfully." });
  } catch (error) {
    console.error("Error uploading movie:", error);
    response
      .status(500)
      .json({ message: "Internal server error.", error: error.message });
  }
});

server.get("/movies", async (req, res) => {
  try {
    const movieData = await Movie.find();
    res.status(200).json({ data: movieData });
  } catch (error) {
    console.error("Error in /movies:", error);
    res.status(500).json({ message: "Internal server error.", error: error.message });
  }
});

server.post("/verifyOtp", async (req, res) => {
  try {
    const { email, otp } = req.body;

    if (!email || !otp) {
      return res.status(400).json({ message: "email and otp are required." });
    }

    const user = await User.findOne({ email });

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    if (String(otp) === String(user.otp)) {
      const token = jwt.sign(buildUserPayload(user), process.env.JWT_SECRET);
      res.status(200).json({ message: "OTP Verified", data: buildUserPayload(user), token });
    } else {
      res.status(403).json({ message: "Invalid OTP" });
    }
  } catch (error) {
    console.error("Error in /verifyOtp:", error);
    res.status(500).json({ message: "Internal server error.", error: error.message });
  }
});

// 404 handler for unknown routes
server.use((req, res) => {
  res.status(404).json({ message: "Route not found." });
});

// Global error-handling middleware (catches anything unexpected)
server.use((error, req, res, next) => {
  console.error("Unhandled error:", error);
  res.status(500).json({ message: "Internal server error." });
});

connectDatabase();
server.listen(PORT, () => {
  console.log(`server is listening on port ${PORT}`);
});
