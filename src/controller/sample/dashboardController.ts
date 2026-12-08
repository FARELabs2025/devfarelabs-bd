import { Request, Response } from "express";
import logger from "../../utils/logger";
import SampleForm from "../../models/sampleForm.model";
import { ObjectId } from "mongodb";
import userDetailsModel from "../../models/userDetails.model";
import moment from "moment-timezone";
import mongoose from "mongoose";

export const userDashboard = async (req: Request, res: Response) => {
  try {
    const { userId, interval = "monthly" } = req.body;

    if (!userId) {
      return res
        .status(400)
        .json({ status: false, message: "Missing userId." });
    }

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res
        .status(400)
        .json({ status: false, message: "Invalid userId format." });
    }

    const user = await userDetailsModel.findById(userId);
    if (!user) {
      return res
        .status(400)
        .json({ status: false, message: "User not found." });
    }

    const totalForms = await SampleForm.countDocuments({
      userId: new mongoose.Types.ObjectId(userId),
      safeDelete: { $ne: true },
    });

    const statusCounts = await SampleForm.aggregate([
      {
        $match: {
          userId: new mongoose.Types.ObjectId(userId),
          safeDelete: { $ne: true },
        },
      },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
        },
      },
    ]);

    const currentMonthStart = moment().startOf("month").toDate();
    const currentMonthEnd = moment().endOf("month").toDate();

    const bookingsStats = await SampleForm.aggregate([
      {
        $match: {
          userId: new mongoose.Types.ObjectId(userId),
          safeDelete: { $ne: true },
          status: "generated", // Only count generated orders, exclude drafts
        },
      },
      {
        $group: {
          _id: null,
          totalCurrentMonthSample: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gte: ["$bookingDate", currentMonthStart] },
                    { $lte: ["$bookingDate", currentMonthEnd] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          pendingSSF: {
            $sum: {
              $cond: [{ $eq: ["$status", "generated"] }, 1, 0], // Count only generated status
            },
          },
          overallOrder: { $sum: 1 }, // Count only generated orders, exclude drafts
        },
      },
    ]);

    const stats = bookingsStats.length
      ? bookingsStats[0]
      : {
          totalCurrentMonthSample: 0,
          pendingSSF: 0,
          overallOrder: 0,
        };

    const groupBy =
      interval === "yearly"
        ? { year: { $year: "$bookingDate" } }
        : interval === "quarterly"
        ? {
            year: { $year: "$bookingDate" },
            quarter: { $ceil: { $divide: [{ $month: "$bookingDate" }, 3] } },
          }
        : {
            year: { $year: "$bookingDate" },
            month: { $month: "$bookingDate" },
          };

    const intervalAggregation = await SampleForm.aggregate([
      {
        $match: {
          userId: new mongoose.Types.ObjectId(userId),
          safeDelete: { $ne: true },
          status: "generated", // Only count generated orders
          bookingDate: { $exists: true, $ne: null },
        },
      },
      {
        $addFields: {
          bookingDate: { $toDate: "$bookingDate" },
        },
      },
      {
        $group: {
          _id: groupBy,
          count: { $sum: 1 },
        },
      },
      {
        $sort: { "_id.year": 1, "_id.month": 1 },
      },
    ]);

    const intervalLabels = intervalAggregation.map((entry) => {
      if (interval === "yearly") return `${entry._id.year}`;
      if (interval === "quarterly")
        return `Q${entry._id.quarter} ${entry._id.year}`;
      return (
        moment()
          .month(entry._id.month - 1)
          .format("MMM") + ` ${entry._id.year}`
      );
    });

    const responseData = {
      totalCurrentMonthSample: stats.totalCurrentMonthSample,
      pendingSSF: stats.pendingSSF,
      overallOrder: stats.overallOrder,
      interval: intervalLabels,
      value: intervalAggregation.map((entry) => entry.count),
    };

    return res.status(200).json({ status: true, data: responseData });
  } catch (error) {
    console.error("Dashboard error:", error);
    logger.error("Error getting data", {
      service: "Dashboard",
      error: error instanceof Error ? error.message : "Unknown error",
    });

    return res.status(500).json({
      status: false,
      message: "Internal server error",
    });
  }
};

export const orderDetails = async (req: Request, res: Response) => {
  try {
    const { userId, managerId } = req.body;

    const userid = userId ? new ObjectId(userId) : null;
    const managerid = managerId ? new ObjectId(managerId) : null;

    if (!userid && !managerid) {
      return res
        .status(400)
        .json({
          status: false,
          message: "Either userId or managerId is required.",
        });
    }

    // Get today's date in IST (what users see)
    const todayIST = moment().tz("Asia/Kolkata");
    const todayDateStr = todayIST.format("YYYY-MM-DD");
    
    // bookingDate is stored as UTC midnight for the selected date
    const startDate = moment.utc(todayDateStr).startOf("day").toDate();
    const endDate = moment.utc(todayDateStr).endOf("day").toDate();

    let orderDetails;

    if (userid) {
      const userExists = await userDetailsModel.findOne({ _id: userid }).lean();

      if (!userExists) {
        return res
          .status(400)
          .json({ status: false, message: "No user exists with this userId." });
      }

      // Filter by bookingDate (not createdAt) to show only today's booking date orders
      orderDetails = await SampleForm.find({
        userId: userid,
        status: "generated", // Only return generated orders
        bookingDate: { $gte: startDate, $lte: endDate }, // Use bookingDate instead of createdAt
        safeDelete: { $ne: true },
      })
        .populate("samplingAddress")
        .populate("reportingAddress")
        .populate("invoiceAddress")
        .populate("courierAddress")
        .lean();
    }

    if(!orderDetails){
        return res.status(400).json({
            status: false,
            message: "SSF does not exists."
        })
    }

    return res.status(200).json({
        status: true,
        message: "Daily order details.",
        data: orderDetails
    })
  } catch (error) {
    console.error("Dashboard error:", error);
    logger.error("Error getting data", {
      service: "Dashboard",
      error: error instanceof Error ? error.message : "Unknown error",
    });

    return res.status(500).json({
      status: false,
      message: "Internal server error",
    });
  }
};

export const managerDailyOrder = async (req: Request, res: Response) => {
  try {
    const { managerId } = req.body;

    if (!managerId) {
      return res
        .status(400)
        .json({
          status: false,
          message: "managerId is required.",
        });
    }

    if (!mongoose.Types.ObjectId.isValid(managerId)) {
      return res
        .status(400)
        .json({ status: false, message: "Invalid managerId format." });
    }

    const manager = await userDetailsModel.findById(managerId);
    if (!manager) {
      return res
        .status(400)
        .json({ status: false, message: "Manager not found." });
    }

    // Get today's date in IST (what users see)
    const todayIST = moment().tz("Asia/Kolkata");
    const todayDateStr = todayIST.format("YYYY-MM-DD");
    
    // bookingDate is stored as UTC midnight for the selected date
    // So for 2025-12-26 IST, it's stored as 2025-12-26T00:00:00.000Z
    // We need to create UTC date range for this date
    const startDate = moment.utc(todayDateStr).startOf("day").toDate();
    const endDate = moment.utc(todayDateStr).endOf("day").toDate();

    // Fetch all orders for the manager's team (including manager's own orders)
    // Filter by bookingDate (not createdAt) to match what users see in the table
    const orderDetails = await SampleForm.find({
      managerId: new mongoose.Types.ObjectId(managerId),
      status: "generated", // Only return generated orders
      bookingDate: { 
        $gte: startDate, 
        $lte: endDate 
      }, // Use bookingDate instead of createdAt to match table display
      safeDelete: { $ne: true },
    })
      .populate("samplingAddress")
      .populate("reportingAddress")
      .populate("invoiceAddress")
      .populate("courierAddress")
      .populate({
        path: "userId",
        select: "userName fullName",
      })
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      status: true,
      message: "Manager daily order details.",
      data: orderDetails,
    });
  } catch (error) {
    console.error("Manager daily order error:", error);
    logger.error("Error getting manager daily order data", {
      service: "Dashboard",
      error: error instanceof Error ? error.message : "Unknown error",
    });

    return res.status(500).json({
      status: false,
      message: "Internal server error",
    });
  }
};

export const managerDashboard = async (req: Request, res: Response) => {
  try {
    const { managerId, interval = "monthly" } = req.body;

    if (!managerId) {
      return res
        .status(400)
        .json({ status: false, message: "Missing managerId." });
    }

    if (!mongoose.Types.ObjectId.isValid(managerId)) {
      return res
        .status(400)
        .json({ status: false, message: "Invalid managerId format." });
    }

    const manager = await userDetailsModel.findById(managerId);
    if (!manager) {
      return res
        .status(400)
        .json({ status: false, message: "Manager not found." });
    }

    const currentMonthStart = moment().startOf("month").toDate();
    const currentMonthEnd = moment().endOf("month").toDate();

    // Debug: Count orders by status
    const draftOrdersCount = await SampleForm.countDocuments({
      managerId: new mongoose.Types.ObjectId(managerId),
      safeDelete: { $ne: true },
      status: "draft",
    });
    
    const generatedOrdersCount = await SampleForm.countDocuments({
      managerId: new mongoose.Types.ObjectId(managerId),
      safeDelete: { $ne: true },
      status: "generated",
    });
    
    const bookingsStats = await SampleForm.aggregate([
      {
        $match: {
          managerId: new mongoose.Types.ObjectId(managerId),
          safeDelete: { $ne: true },
          status: "generated", // Only count generated status, exclude drafts
        },
      },
      {
        $group: {
          _id: null,
          totalCurrentMonthSample: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "generated"] }, // Only count generated for monthly
                    { $gte: ["$bookingDate", currentMonthStart] },
                    { $lte: ["$bookingDate", currentMonthEnd] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          pendingSSF: {
            $sum: {
              $cond: [{ $eq: ["$status", "generated"] }, 1, 0], // Count generated status
            },
          },
          overallOrder: { $sum: 1 }, // Count only generated orders, exclude drafts
        },
      },
    ]);

    const stats = bookingsStats.length
      ? bookingsStats[0]
      : {
          totalCurrentMonthSample: 0,
          pendingSSF: 0,
          overallOrder: 0,
        };

    const groupBy =
      interval === "yearly"
        ? { year: { $year: "$bookingDate" } }
        : interval === "quarterly"
        ? {
            year: { $year: "$bookingDate" },
            quarter: { $ceil: { $divide: [{ $month: "$bookingDate" }, 3] } },
          }
        : {
            year: { $year: "$bookingDate" },
            month: { $month: "$bookingDate" },
          };

    const intervalAggregation = await SampleForm.aggregate([
      {
        $match: {
          managerId: new mongoose.Types.ObjectId(managerId),
          safeDelete: { $ne: true },
          status: "generated", // Only count generated orders
          bookingDate: { $exists: true, $ne: null },
        },
      },
      {
        $addFields: {
          bookingDate: { $toDate: "$bookingDate" },
        },
      },
      {
        $group: {
          _id: groupBy,
          count: { $sum: 1 },
        },
      },
      {
        $sort: { "_id.year": 1, "_id.month": 1 },
      },
    ]);

    const intervalLabels = intervalAggregation.map((entry) => {
      if (interval === "yearly") return `${entry._id.year}`;
      if (interval === "quarterly")
        return `Q${entry._id.quarter} ${entry._id.year}`;
      return (
        moment()
          .month(entry._id.month - 1)
          .format("MMM") + ` ${entry._id.year}`
      );
    });

    // Get all users created by this manager (same logic as getAllUser endpoint)
    const bdUsers = await userDetailsModel.find({
      createdBy: new mongoose.Types.ObjectId(managerId),
      safeDelete: { $ne: true },
      isActive: true
    })
    .select("-password -token")
    .populate("role", "roleName")
    .lean();

    // Get per-user data for chart
    const perUserData: Record<string, number[]> = {};
    
    // Initialize arrays for each user with zeros matching interval length
    const zeroArray = new Array(intervalLabels.length).fill(0);
    
    for (const bdUser of bdUsers) {
      const userId = bdUser._id.toString();
      perUserData[userId] = [...zeroArray];
      
      // Get this user's data aggregated by interval
      const userIntervalData = await SampleForm.aggregate([
        {
          $match: {
            userId: new mongoose.Types.ObjectId(userId),
            managerId: new mongoose.Types.ObjectId(managerId),
            safeDelete: { $ne: true },
            status: "generated", // Only count generated orders
            bookingDate: { $exists: true, $ne: null },
          },
        },
        {
          $addFields: {
            bookingDate: { $toDate: "$bookingDate" },
          },
        },
        {
          $group: {
            _id: groupBy,
            count: { $sum: 1 },
          },
        },
        {
          $sort: { "_id.year": 1, "_id.month": 1 },
        },
      ]);

      // Map user's data to the correct positions in the array
      userIntervalData.forEach((entry) => {
        let label = '';
        if (interval === "yearly") {
          label = `${entry._id.year}`;
        } else if (interval === "quarterly") {
          label = `Q${entry._id.quarter} ${entry._id.year}`;
        } else {
          label = moment().month(entry._id.month - 1).format("MMM") + ` ${entry._id.year}`;
        }
        
        const index = intervalLabels.indexOf(label);
        if (index !== -1) {
          perUserData[userId][index] = entry.count;
        }
      });
    }

    // Build response data with per-user arrays
    const responseData: any = {
      totalCurrentMonthSample: stats.totalCurrentMonthSample,
      pendingSSF: stats.pendingSSF,
      overallOrder: stats.overallOrder,
      interval: intervalLabels,
      value: intervalAggregation.map((entry) => entry.count),
    };

    // Add per-user data using user names as keys (for chart display)
    // Also add userId as key for matching flexibility
    bdUsers.forEach((user) => {
      const userId = user._id.toString();
      const userName = user.fullName || user.userName || userId;
      const userDataArray = perUserData[userId] || zeroArray;
      
      // Use userName as primary key for chart display
      responseData[userName] = userDataArray;
      // Also add userId as key for matching
      responseData[userId] = userDataArray;
      // Add user object reference for debugging
      responseData[`_user_${userId}`] = {
        _id: userId,
        userName: user.userName,
        fullName: user.fullName,
        email: user.email
      };
    });

    return res.status(200).json({ status: true, data: responseData });
  } catch (error) {
    console.error("Manager dashboard error:", error);
    logger.error("Error getting manager dashboard data", {
      service: "Dashboard",
      error: error instanceof Error ? error.message : "Unknown error",
    });

    return res.status(500).json({
      status: false,
      message: "Internal server error",
    });
  }
};
