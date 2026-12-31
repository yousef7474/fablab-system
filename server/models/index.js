const { sequelize, testConnection } = require('../config/database');
const User = require('./User');
const Registration = require('./Registration');
const Admin = require('./Admin');
const Employee = require('./Employee');
const Task = require('./Task');
const Notification = require('./Notification');
const Rating = require('./Rating');
const Volunteer = require('./Volunteer');
const VolunteerOpportunity = require('./VolunteerOpportunity');
const VolunteerRating = require('./VolunteerRating');
const Worker = require('./Worker');
const WorkerOpportunity = require('./WorkerOpportunity');
const WorkerRating = require('./WorkerRating');
const VolunteerReceipt = require('./VolunteerReceipt');
const WorkerReceipt = require('./WorkerReceipt');
const SummerProgram = require('./SummerProgram');
const SummerTeacher = require('./SummerTeacher');
const SummerTeacherRating = require('./SummerTeacherRating');
const SummerStudent = require('./SummerStudent');
const Intern = require('./Intern');
const InternTraining = require('./InternTraining');
const InternRating = require('./InternRating');
const InternAttendance = require('./InternAttendance');
const ManagerTodo = require('./ManagerTodo');
const ManagerTodoHistory = require('./ManagerTodoHistory');
const Workspace = require('./Workspace');
const WorkspaceRating = require('./WorkspaceRating');
const SectionAvailability = require('./SectionAvailability');
const EliteUser = require('./EliteUser');
const EliteRating = require('./EliteRating');
const EliteCredit = require('./EliteCredit');
const EliteTask = require('./EliteTask');
const EliteWork = require('./EliteWork');
const EliteSchedule = require('./EliteSchedule');
const EliteCourse = require('./EliteCourse');
const EliteCourseLesson = require('./EliteCourseLesson');
const EliteCourseEnrollment = require('./EliteCourseEnrollment');
const EliteLessonProgress = require('./EliteLessonProgress');
const EliteCourseQuiz = require('./EliteCourseQuiz');
const EliteQuizQuestion = require('./EliteQuizQuestion');
const EliteQuizAttempt = require('./EliteQuizAttempt');
const Settings = require('./Settings');
const WorkingHoursOverride = require('./WorkingHoursOverride');
const Borrowing = require('./Borrowing');
const BorrowingFile = require('./BorrowingFile');
const Education = require('./Education');
const EducationRating = require('./EducationRating');
const EducationStudent = require('./EducationStudent');
const EducationAttendance = require('./EducationAttendance');
const EmployeeEvaluation = require('./EmployeeEvaluation');
const EmployeeActivity = require('./EmployeeActivity');
const Workshop = require('./Workshop');
const WorkshopStudent = require('./WorkshopStudent');
const WorkshopCoupon = require('./WorkshopCoupon');
const RegistrationClosure = require('./RegistrationClosure');
const MawhbaStudent = require('./MawhbaStudent');
const MawhbaCourseColor = require('./MawhbaCourseColor');
const MawhbaAttendance = require('./MawhbaAttendance');
const MawhbaSeason = require('./MawhbaSeason');
const VolunteerAttendance = require('./VolunteerAttendance');
const FablabStaff = require('./FablabStaff');
const FablabStaffAttendance = require('./FablabStaffAttendance');
const OvertimeRequest = require('./OvertimeRequest');
const TrainerAssistant = require('./TrainerAssistant');
const TrainerAssignment = require('./TrainerAssignment');
const TrainerAssistantAttendance = require('./TrainerAssistantAttendance');
const Customer = require('./Customer');
const Contract = require('./Contract');
const SummerStudentAttendance = require('./SummerStudentAttendance');
const FablabVisit = require('./FablabVisit');
const FablabVisitSlot = require('./FablabVisitSlot');
const WorkshopTeacher = require('./WorkshopTeacher');
const SiteMedia = require('./SiteMedia');
const SiteWorkshopArchive = require('./SiteWorkshopArchive');
const SiteStory = require('./SiteStory');
const TalentApplication = require('./TalentApplication');
const InternshipOpportunity = require('./InternshipOpportunity');
const InternshipApplication = require('./InternshipApplication');
const SiteContactMessage = require('./SiteContactMessage');
const BeneficiaryFeedback = require('./BeneficiaryFeedback');
const PaymentPage = require('./PaymentPage');
const PaymentSubmission = require('./PaymentSubmission');
const PaymentCoupon = require('./PaymentCoupon');
const FabForm = require('./FabForm');
const FabFormResponse = require('./FabFormResponse');
const FabFormCheckin = require('./FabFormCheckin');
const CertificateTemplate = require('./CertificateTemplate');
const CertificateBatch = require('./CertificateBatch');
const WorkspaceRequest = require('./WorkspaceRequest');
const WorkspaceDayLog = require('./WorkspaceDayLog');
const WorkspaceAttendance = require('./WorkspaceAttendance');
const BeneficiaryAttendance = require('./BeneficiaryAttendance');
const TrainingKit = require('./TrainingKit');
const TrainingKitVersion = require('./TrainingKitVersion');
const TrainingKitFile = require('./TrainingKitFile');
const ExecutionPlan = require('./ExecutionPlan');
const ExecutionPlanVersion = require('./ExecutionPlanVersion');
const ExecutionPlanFile = require('./ExecutionPlanFile');
const PlanSession = require('./PlanSession');
const PlanDisruption = require('./PlanDisruption');
const MonthlyReport = require('./MonthlyReport');
const MonthlyReportFile = require('./MonthlyReportFile');
const WorkshopRequest = require('./WorkshopRequest');
const WorkshopRequestVersion = require('./WorkshopRequestVersion');
const WorkshopRequestFile = require('./WorkshopRequestFile');
const FinancialRequest = require('./FinancialRequest');
const FinancialRequestVersion = require('./FinancialRequestVersion');
const FinancialRequestFile = require('./FinancialRequestFile');
const ProductRequest = require('./ProductRequest');
const ProductRequestVersion = require('./ProductRequestVersion');
const ProductRequestFile = require('./ProductRequestFile');
const MeetingRequest = require('./MeetingRequest');
const MeetingRequestVersion = require('./MeetingRequestVersion');
const MeetingRequestFile = require('./MeetingRequestFile');
const OnlineMeeting = require('./OnlineMeeting');
const OnlineMeetingGuest = require('./OnlineMeetingGuest');
const Consultation = require('./Consultation');
const ManagerSession = require('./ManagerSession');
const CustodyRecord = require('./CustodyRecord');
const CustodyFile = require('./CustodyFile');
const StaffMessage = require('./StaffMessage');
const StaffMessageFile = require('./StaffMessageFile');
const { ChatConversation, ChatMember, ChatMessage, ChatFile } = require('./Chat');
const MediaRequest = require('./MediaRequest');
const MediaRequestEvent = require('./MediaRequestEvent');
const MediaRequestFile = require('./MediaRequestFile');
const CalendarEvent = require('./CalendarEvent');
const StoreItem = require('./StoreItem');
const StoreOrder = require('./StoreOrder');
const DiscountCoupon = require('./DiscountCoupon');
const StoreCustomer = require('./StoreCustomer');
const SummerSeason = require('./SummerSeason');
const Print3DRequest = require('./Print3DRequest');
const Print3DCoupon = require('./Print3DCoupon');
const InstitutionProject = require('./InstitutionProject');
const VolunteerOpportunityRequest = require('./VolunteerOpportunityRequest');
const ApprovalArchive = require('./ApprovalArchive');
const ProjectSupportRequest = require('./ProjectSupportRequest');
const { ProjectFollowUpEntry, ProjectFollowUpFile } = require('./ProjectFollowUp');
const { ProjectFinanceRequest, ProjectInvoice } = require('./ProjectFinance');
const ProjectHandover = require('./ProjectHandover');
const ProductExecution = require('./ProductExecution');
const PlatformYear = require('./PlatformYear');
const { ApiClient, ApiAccessLog } = require('./ApiClient');
const ProjectSupportQuota = require('./ProjectSupportQuota');
const { ServiceAssignment, ServiceAssignmentFile } = require('./ServiceAssignment');
const ServiceEvent = require('./ServiceEvent');
const ExecutiveMessage = require('./ExecutiveMessage');
const ExecutiveMessageFile = require('./ExecutiveMessageFile');
const PushSubscription = require('./PushSubscription');

MawhbaAttendance.belongsTo(MawhbaStudent, { foreignKey: 'studentId', as: 'student', constraints: false });
MawhbaStudent.hasMany(MawhbaAttendance, { foreignKey: 'studentId', as: 'attendance', constraints: false });

SummerStudentAttendance.belongsTo(SummerStudent, { foreignKey: 'studentId', as: 'student', constraints: false });
SummerStudent.hasMany(SummerStudentAttendance, { foreignKey: 'studentId', as: 'attendance', constraints: false });

MawhbaStudent.belongsTo(MawhbaSeason, { foreignKey: 'seasonId', as: 'season', constraints: false });
MawhbaSeason.hasMany(MawhbaStudent, { foreignKey: 'seasonId', as: 'students', constraints: false });

VolunteerAttendance.belongsTo(Volunteer, { foreignKey: 'volunteerId', as: 'volunteer', constraints: false });
Volunteer.hasMany(VolunteerAttendance, { foreignKey: 'volunteerId', as: 'attendance', constraints: false });

TrainerAssistantAttendance.belongsTo(TrainerAssistant, { foreignKey: 'trainerId', as: 'trainer', constraints: false });
TrainerAssistant.hasMany(TrainerAssistantAttendance, { foreignKey: 'trainerId', as: 'attendance', constraints: false });

FablabStaffAttendance.belongsTo(FablabStaff, { foreignKey: 'staffId', as: 'staff', constraints: false });
FablabStaff.hasMany(FablabStaffAttendance, { foreignKey: 'staffId', as: 'attendance', constraints: false });

// Assistant trainer ↔ per-chance assignments
TrainerAssignment.belongsTo(TrainerAssistant, { foreignKey: 'trainerId', as: 'trainer', constraints: false });
TrainerAssistant.hasMany(TrainerAssignment, { foreignKey: 'trainerId', as: 'assignments', constraints: false });

// Define relationships
User.hasMany(Registration, { foreignKey: 'userId', as: 'registrations' });
Registration.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Beneficiary attendance (card scans at the unified station). No DB-level
// FK constraints so deleting a user/registration never blocks on history.
BeneficiaryAttendance.belongsTo(User, { foreignKey: 'userId', as: 'user', constraints: false });
BeneficiaryAttendance.belongsTo(Registration, { foreignKey: 'registrationId', as: 'registration', constraints: false });

// Task relationships
Task.belongsTo(Employee, { foreignKey: 'employeeId', as: 'assignee' });
Employee.hasMany(Task, { foreignKey: 'employeeId', as: 'tasks' });

Task.belongsTo(Admin, { foreignKey: { name: 'createdById', allowNull: true }, as: 'creator', constraints: false });
Admin.hasMany(Task, { foreignKey: 'createdById', as: 'createdTasks' });

Task.belongsTo(Employee, { foreignKey: 'createdByEmployeeId', as: 'employeeCreator' });
Employee.hasMany(Task, { foreignKey: 'createdByEmployeeId', as: 'selfCreatedTasks' });

// Rating relationships
Rating.belongsTo(Employee, { foreignKey: 'employeeId', as: 'employee' });
Employee.hasMany(Rating, { foreignKey: 'employeeId', as: 'ratings' });

Rating.belongsTo(Admin, { foreignKey: { name: 'createdById', allowNull: true }, as: 'ratedBy', constraints: false });
Admin.hasMany(Rating, { foreignKey: 'createdById', as: 'givenRatings' });

// Volunteer relationships
VolunteerOpportunity.belongsTo(Volunteer, { foreignKey: 'volunteerId', as: 'volunteer' });
Volunteer.hasMany(VolunteerOpportunity, { foreignKey: 'volunteerId', as: 'opportunities' });

VolunteerOpportunity.belongsTo(Admin, { foreignKey: 'createdById', as: 'creator' });
Admin.hasMany(VolunteerOpportunity, { foreignKey: 'createdById', as: 'createdOpportunities' });

// Volunteer Rating relationships
VolunteerRating.belongsTo(Volunteer, { foreignKey: 'volunteerId', as: 'volunteer' });
Volunteer.hasMany(VolunteerRating, { foreignKey: 'volunteerId', as: 'ratings' });

VolunteerRating.belongsTo(VolunteerOpportunity, { foreignKey: 'opportunityId', as: 'opportunity' });
VolunteerOpportunity.hasMany(VolunteerRating, { foreignKey: 'opportunityId', as: 'ratings' });

VolunteerRating.belongsTo(Admin, { foreignKey: 'createdById', as: 'ratedBy' });
Admin.hasMany(VolunteerRating, { foreignKey: 'createdById', as: 'givenVolunteerRatings' });

// Worker relationships (parallel to volunteer)
WorkerOpportunity.belongsTo(Worker, { foreignKey: 'workerId', as: 'worker' });
Worker.hasMany(WorkerOpportunity, { foreignKey: 'workerId', as: 'opportunities' });

WorkerOpportunity.belongsTo(Admin, { foreignKey: 'createdById', as: 'creator' });
Admin.hasMany(WorkerOpportunity, { foreignKey: 'createdById', as: 'createdWorkerOpportunities' });

WorkerRating.belongsTo(Worker, { foreignKey: 'workerId', as: 'worker' });
Worker.hasMany(WorkerRating, { foreignKey: 'workerId', as: 'ratings' });

WorkerRating.belongsTo(WorkerOpportunity, { foreignKey: 'opportunityId', as: 'opportunity' });
WorkerOpportunity.hasMany(WorkerRating, { foreignKey: 'opportunityId', as: 'ratings' });

WorkerRating.belongsTo(Admin, { foreignKey: 'createdById', as: 'ratedBy' });
Admin.hasMany(WorkerRating, { foreignKey: 'createdById', as: 'givenWorkerRatings' });

// Receipt relationships
VolunteerReceipt.belongsTo(Volunteer, { foreignKey: 'volunteerId', as: 'volunteer' });
Volunteer.hasMany(VolunteerReceipt, { foreignKey: 'volunteerId', as: 'receipts' });
VolunteerReceipt.belongsTo(Admin, { foreignKey: 'createdById', as: 'creator', constraints: false });

WorkerReceipt.belongsTo(Worker, { foreignKey: 'workerId', as: 'worker' });
Worker.hasMany(WorkerReceipt, { foreignKey: 'workerId', as: 'receipts' });
WorkerReceipt.belongsTo(Admin, { foreignKey: 'createdById', as: 'creator', constraints: false });

// Summer FabLab relationships
SummerProgram.belongsTo(SummerTeacher, { foreignKey: 'teacherId', as: 'teacher', constraints: false });
SummerTeacher.hasMany(SummerProgram,   { foreignKey: 'teacherId', as: 'programs', constraints: false });

SummerTeacherRating.belongsTo(SummerTeacher, { foreignKey: 'teacherId', as: 'teacher', constraints: false });
SummerTeacher.hasMany(SummerTeacherRating,   { foreignKey: 'teacherId', as: 'ratings', constraints: false });
SummerTeacherRating.belongsTo(SummerProgram, { foreignKey: 'programId', as: 'program', constraints: false });

SummerStudent.belongsTo(SummerProgram, { foreignKey: 'programId', as: 'program', constraints: false });
SummerProgram.hasMany(SummerStudent,   { foreignKey: 'programId', as: 'students', constraints: false });

// Summer Volunteers are just Volunteers with a summerProgramId set.
Volunteer.belongsTo(SummerProgram,    { foreignKey: 'summerProgramId', as: 'summerProgram', constraints: false });
SummerProgram.hasMany(Volunteer,      { foreignKey: 'summerProgramId', as: 'summerVolunteers', constraints: false });

// Summer seasons ↔ programs / teachers / students.
SummerProgram.belongsTo(SummerSeason, { foreignKey: 'seasonId', as: 'season', constraints: false });
SummerSeason.hasMany(SummerProgram,   { foreignKey: 'seasonId', as: 'programs', constraints: false });
SummerTeacher.belongsTo(SummerSeason, { foreignKey: 'seasonId', as: 'season', constraints: false });
SummerSeason.hasMany(SummerTeacher,   { foreignKey: 'seasonId', as: 'teachers', constraints: false });
SummerStudent.belongsTo(SummerSeason, { foreignKey: 'seasonId', as: 'season', constraints: false });
SummerSeason.hasMany(SummerStudent,   { foreignKey: 'seasonId', as: 'students', constraints: false });

// Intern relationships
InternTraining.belongsTo(Intern, { foreignKey: 'internId', as: 'intern' });
Intern.hasMany(InternTraining, { foreignKey: 'internId', as: 'trainings' });

InternTraining.belongsTo(Admin, { foreignKey: 'createdById', as: 'creator' });
Admin.hasMany(InternTraining, { foreignKey: 'createdById', as: 'createdTrainings' });

// Intern Rating relationships
InternRating.belongsTo(Intern, { foreignKey: 'internId', as: 'intern' });
Intern.hasMany(InternRating, { foreignKey: 'internId', as: 'ratings' });

InternRating.belongsTo(InternTraining, { foreignKey: 'trainingId', as: 'training' });
InternTraining.hasMany(InternRating, { foreignKey: 'trainingId', as: 'ratings' });

InternRating.belongsTo(Admin, { foreignKey: 'createdById', as: 'ratedBy' });
Admin.hasMany(InternRating, { foreignKey: 'createdById', as: 'givenInternRatings' });

// Intern ↔ attendance (mirror of VolunteerAttendance relation)
InternAttendance.belongsTo(Intern, { foreignKey: 'internId', as: 'intern', constraints: false });
Intern.hasMany(InternAttendance, { foreignKey: 'internId', as: 'attendance', constraints: false });

// Manager Todo relationships
ManagerTodo.belongsTo(Admin, { foreignKey: 'managerId', as: 'manager' });
Admin.hasMany(ManagerTodo, { foreignKey: 'managerId', as: 'todos' });

// Manager Todo History relationships
ManagerTodo.hasMany(ManagerTodoHistory, { foreignKey: 'todoId', as: 'history' });
ManagerTodoHistory.belongsTo(ManagerTodo, { foreignKey: 'todoId', as: 'todo' });

// Workspace relationships
Workspace.belongsTo(Admin, { foreignKey: 'createdById', as: 'creator' });
Admin.hasMany(Workspace, { foreignKey: 'createdById', as: 'workspaces' });

// Workspace Rating relationships
WorkspaceRating.belongsTo(Workspace, { foreignKey: 'workspaceId', as: 'workspace' });
Workspace.hasMany(WorkspaceRating, { foreignKey: 'workspaceId', as: 'ratings' });

WorkspaceRating.belongsTo(Admin, { foreignKey: 'createdById', as: 'ratedBy' });
Admin.hasMany(WorkspaceRating, { foreignKey: 'createdById', as: 'givenWorkspaceRatings' });

// Section Availability relationships
SectionAvailability.belongsTo(Admin, { foreignKey: 'createdById', as: 'creator' });
Admin.hasMany(SectionAvailability, { foreignKey: 'createdById', as: 'createdDeactivations' });

SectionAvailability.belongsTo(Admin, { foreignKey: 'reactivatedById', as: 'reactivatedBy' });

// Elite Rating relationships
EliteRating.belongsTo(EliteUser, { foreignKey: 'eliteId', as: 'eliteUser' });
EliteUser.hasMany(EliteRating, { foreignKey: 'eliteId', as: 'ratings' });

EliteRating.belongsTo(Admin, { foreignKey: 'ratedById', as: 'ratedBy' });
Admin.hasMany(EliteRating, { foreignKey: 'ratedById', as: 'givenEliteRatings' });

// Elite Credit relationships
EliteCredit.belongsTo(EliteUser, { foreignKey: 'eliteId', as: 'eliteUser' });
EliteUser.hasMany(EliteCredit, { foreignKey: 'eliteId', as: 'credits' });

EliteCredit.belongsTo(Admin, { foreignKey: 'createdById', as: 'createdBy' });
Admin.hasMany(EliteCredit, { foreignKey: 'createdById', as: 'givenEliteCredits' });

// Elite Task relationships
EliteTask.belongsTo(EliteUser, { foreignKey: 'eliteId', as: 'eliteUser' });
EliteUser.hasMany(EliteTask, { foreignKey: 'eliteId', as: 'tasks' });

EliteTask.belongsTo(Admin, { foreignKey: 'createdById', as: 'creator' });
Admin.hasMany(EliteTask, { foreignKey: 'createdById', as: 'createdEliteTasks' });

// Elite Work relationships
EliteWork.belongsTo(EliteUser, { foreignKey: 'eliteId', as: 'eliteUser' });
EliteUser.hasMany(EliteWork, { foreignKey: 'eliteId', as: 'works' });

EliteWork.belongsTo(EliteTask, { foreignKey: 'taskId', as: 'task' });
EliteTask.hasMany(EliteWork, { foreignKey: 'taskId', as: 'submissions' });

EliteWork.belongsTo(Admin, { foreignKey: 'reviewedById', as: 'reviewer' });
Admin.hasMany(EliteWork, { foreignKey: 'reviewedById', as: 'reviewedWorks' });

// Elite Schedule relationships
EliteSchedule.belongsTo(EliteUser, { foreignKey: 'eliteId', as: 'eliteUser' });
EliteUser.hasMany(EliteSchedule, { foreignKey: 'eliteId', as: 'schedules' });

EliteSchedule.belongsTo(Admin, { foreignKey: 'createdById', as: 'creator' });
Admin.hasMany(EliteSchedule, { foreignKey: 'createdById', as: 'createdSchedules' });

// Elite Course relationships
EliteCourse.belongsTo(Admin, { foreignKey: 'createdById', as: 'courseCreator' });
Admin.hasMany(EliteCourse, { foreignKey: 'createdById', as: 'createdCourses' });

EliteCourse.hasMany(EliteCourseLesson, { foreignKey: 'courseId', as: 'lessons' });
EliteCourseLesson.belongsTo(EliteCourse, { foreignKey: 'courseId', as: 'course' });

EliteCourse.hasMany(EliteCourseEnrollment, { foreignKey: 'courseId', as: 'enrollments' });
EliteCourseEnrollment.belongsTo(EliteCourse, { foreignKey: 'courseId', as: 'course' });

EliteCourseEnrollment.belongsTo(EliteUser, { foreignKey: 'eliteId', as: 'eliteUser' });
EliteUser.hasMany(EliteCourseEnrollment, { foreignKey: 'eliteId', as: 'courseEnrollments' });

EliteCourseEnrollment.hasMany(EliteLessonProgress, { foreignKey: 'enrollmentId', as: 'lessonProgress' });
EliteLessonProgress.belongsTo(EliteCourseEnrollment, { foreignKey: 'enrollmentId', as: 'enrollment' });

EliteLessonProgress.belongsTo(EliteCourseLesson, { foreignKey: 'lessonId', as: 'lesson' });
EliteCourseLesson.hasMany(EliteLessonProgress, { foreignKey: 'lessonId', as: 'progress' });

EliteCourse.hasOne(EliteCourseQuiz, { foreignKey: 'courseId', as: 'quiz' });
EliteCourseQuiz.belongsTo(EliteCourse, { foreignKey: 'courseId', as: 'course' });

EliteCourseQuiz.hasMany(EliteQuizQuestion, { foreignKey: 'quizId', as: 'questions' });
EliteQuizQuestion.belongsTo(EliteCourseQuiz, { foreignKey: 'quizId', as: 'quiz' });

EliteCourseQuiz.hasMany(EliteQuizAttempt, { foreignKey: 'quizId', as: 'attempts' });
EliteQuizAttempt.belongsTo(EliteCourseQuiz, { foreignKey: 'quizId', as: 'quiz' });

EliteQuizAttempt.belongsTo(EliteUser, { foreignKey: 'eliteId', as: 'eliteUser' });
EliteUser.hasMany(EliteQuizAttempt, { foreignKey: 'eliteId', as: 'quizAttempts' });

EliteQuizAttempt.belongsTo(EliteCourseEnrollment, { foreignKey: 'enrollmentId', as: 'enrollment' });
EliteCourseEnrollment.hasMany(EliteQuizAttempt, { foreignKey: 'enrollmentId', as: 'quizAttempts' });

// Working Hours Override relationships
WorkingHoursOverride.belongsTo(Admin, { foreignKey: 'createdById', as: 'creator' });
Admin.hasMany(WorkingHoursOverride, { foreignKey: 'createdById', as: 'createdOverrides' });

// Borrowing relationships
Borrowing.belongsTo(User, { foreignKey: 'userId', as: 'user' });
User.hasMany(Borrowing, { foreignKey: 'userId', as: 'borrowings' });

Borrowing.belongsTo(Admin, { foreignKey: 'approvedById', as: 'approvedBy' });
Admin.hasMany(Borrowing, { foreignKey: 'approvedById', as: 'approvedBorrowings' });

Borrowing.belongsTo(Admin, { foreignKey: 'returnedById', as: 'returnProcessor' });
Admin.hasMany(Borrowing, { foreignKey: 'returnedById', as: 'processedReturns' });
Borrowing.hasMany(BorrowingFile, { foreignKey: 'borrowingId', as: 'files', onDelete: 'CASCADE' });
BorrowingFile.belongsTo(Borrowing, { foreignKey: 'borrowingId', as: 'borrowing' });

// Education relationships
Education.belongsTo(User, { foreignKey: 'userId', as: 'user' });
User.hasMany(Education, { foreignKey: 'userId', as: 'educations' });

Education.belongsTo(Admin, { foreignKey: 'approvedById', as: 'approvedBy' });
Admin.hasMany(Education, { foreignKey: 'approvedById', as: 'approvedEducations' });

// Education Rating relationships
EducationRating.belongsTo(Education, { foreignKey: 'educationId', as: 'education' });
Education.hasMany(EducationRating, { foreignKey: 'educationId', as: 'ratings' });

EducationRating.belongsTo(Admin, { foreignKey: 'createdById', as: 'ratedBy' });
Admin.hasMany(EducationRating, { foreignKey: 'createdById', as: 'givenEducationRatings' });

// Education Student relationships
EducationStudent.belongsTo(Education, { foreignKey: 'educationId', as: 'education' });
Education.hasMany(EducationStudent, { foreignKey: 'educationId', as: 'students' });

// Education Attendance relationships
EducationAttendance.belongsTo(Education, { foreignKey: 'educationId', as: 'education' });
Education.hasMany(EducationAttendance, { foreignKey: 'educationId', as: 'attendance' });

EducationAttendance.belongsTo(EducationStudent, { foreignKey: 'studentId', as: 'student' });
EducationStudent.hasMany(EducationAttendance, { foreignKey: 'studentId', as: 'attendance' });

// Employee Evaluation relationships
EmployeeEvaluation.belongsTo(Employee, { foreignKey: 'employeeId', as: 'employee' });
Employee.hasMany(EmployeeEvaluation, { foreignKey: 'employeeId', as: 'evaluations' });

EmployeeEvaluation.belongsTo(Admin, { foreignKey: 'createdById', as: 'evaluator' });
Admin.hasMany(EmployeeEvaluation, { foreignKey: 'createdById', as: 'createdEvaluations' });

// Employee Activity relationships
EmployeeActivity.belongsTo(Employee, { foreignKey: 'employeeId', as: 'employee' });
Employee.hasMany(EmployeeActivity, { foreignKey: 'employeeId', as: 'activities' });

// Workshop relationships
Workshop.belongsTo(Admin, { foreignKey: 'createdById', as: 'creator', constraints: false });
Workshop.belongsTo(Employee, { foreignKey: 'assignedEmployeeId', as: 'assignedEmployee' });
Employee.hasMany(Workshop, { foreignKey: 'assignedEmployeeId', as: 'assignedWorkshops' });
Workshop.hasMany(WorkshopStudent, { foreignKey: 'workshopId', as: 'students' });
WorkshopStudent.belongsTo(Workshop, { foreignKey: 'workshopId', as: 'workshop' });

// Payment pages (admin "صفحات الدفع") and the payments made through them
PaymentPage.hasMany(PaymentSubmission, { foreignKey: 'pageId', as: 'submissions' });
PaymentSubmission.belongsTo(PaymentPage, { foreignKey: 'pageId', as: 'page' });
PaymentPage.hasMany(PaymentCoupon, { foreignKey: 'pageId', as: 'coupons' });

// FabLab forms (admin "نماذج فاب لاب") and their answers
FabForm.hasMany(FabFormResponse, { foreignKey: 'formId', as: 'responses' });
FabFormResponse.belongsTo(FabForm, { foreignKey: 'formId', as: 'form' });

// Workspace bookings: the day-by-day ratings of an accepted booking
WorkspaceRequest.hasMany(WorkspaceDayLog, { foreignKey: 'requestId', as: 'dayLogs' });
WorkspaceDayLog.belongsTo(WorkspaceRequest, { foreignKey: 'requestId', as: 'request' });

// Training kits: author, submitted versions (edit history) and files.
TrainingKit.belongsTo(Employee, { foreignKey: 'employeeId', as: 'author' });
TrainingKit.hasMany(TrainingKitVersion, { foreignKey: 'kitId', as: 'versions', onDelete: 'CASCADE' });
TrainingKitVersion.belongsTo(TrainingKit, { foreignKey: 'kitId', as: 'kit' });
TrainingKit.hasMany(TrainingKitFile, { foreignKey: 'kitId', as: 'files', onDelete: 'CASCADE' });

// Execution plans (الخطة التنفيذية): same shape as the training kits.
ExecutionPlan.belongsTo(Employee, { foreignKey: 'employeeId', as: 'author' });
ExecutionPlan.hasMany(ExecutionPlanVersion, { foreignKey: 'planId', as: 'versions', onDelete: 'CASCADE' });
ExecutionPlanVersion.belongsTo(ExecutionPlan, { foreignKey: 'planId', as: 'plan' });
ExecutionPlan.hasMany(ExecutionPlanFile, { foreignKey: 'planId', as: 'files', onDelete: 'CASCADE' });

// Workshop requests (طلب ورشة من حقيبة معتمدة): same shape again.
WorkshopRequest.belongsTo(Employee, { foreignKey: 'employeeId', as: 'author' });
WorkshopRequest.hasMany(WorkshopRequestVersion, { foreignKey: 'requestId', as: 'versions', onDelete: 'CASCADE' });
WorkshopRequestVersion.belongsTo(WorkshopRequest, { foreignKey: 'requestId', as: 'request' });
WorkshopRequest.hasMany(WorkshopRequestFile, { foreignKey: 'requestId', as: 'files', onDelete: 'CASCADE' });

// Financial requests (طلب صرف مالي): same shape again.
FinancialRequest.belongsTo(Employee, { foreignKey: 'employeeId', as: 'author' });
FinancialRequest.hasMany(FinancialRequestVersion, { foreignKey: 'requestId', as: 'versions', onDelete: 'CASCADE' });
FinancialRequestVersion.belongsTo(FinancialRequest, { foreignKey: 'requestId', as: 'request' });
FinancialRequest.hasMany(FinancialRequestFile, { foreignKey: 'requestId', as: 'files', onDelete: 'CASCADE' });
ProductRequest.belongsTo(Employee, { foreignKey: 'employeeId', as: 'author' });
ProductRequest.hasMany(ProductRequestVersion, { foreignKey: 'requestId', as: 'versions', onDelete: 'CASCADE' });
ProductRequestVersion.belongsTo(ProductRequest, { foreignKey: 'requestId', as: 'request' });
ProductRequest.hasMany(ProductRequestFile, { foreignKey: 'requestId', as: 'files', onDelete: 'CASCADE' });

// Technical meeting proposals (مقترح لقاء تقني)
MeetingRequest.belongsTo(Employee, { foreignKey: 'employeeId', as: 'author' });
MeetingRequest.hasMany(MeetingRequestVersion, { foreignKey: 'requestId', as: 'versions', onDelete: 'CASCADE' });
MeetingRequestVersion.belongsTo(MeetingRequest, { foreignKey: 'requestId', as: 'request' });
MeetingRequest.hasMany(MeetingRequestFile, { foreignKey: 'requestId', as: 'files', onDelete: 'CASCADE' });

// Online meetings (الاجتماعات الأونلاين) and their invited beneficiaries
OnlineMeeting.belongsTo(Employee, { foreignKey: 'hostEmployeeId', as: 'host', constraints: false });
OnlineMeeting.hasMany(OnlineMeetingGuest, { foreignKey: 'meetingId', as: 'guests', onDelete: 'CASCADE' });
OnlineMeetingGuest.belongsTo(OnlineMeeting, { foreignKey: 'meetingId', as: 'meeting' });
Consultation.belongsTo(Employee, { foreignKey: 'consultantEmployeeId', as: 'consultant', constraints: false });
Consultation.belongsTo(OnlineMeeting, { foreignKey: 'onlineMeetingId', as: 'meeting', constraints: false });
CustodyRecord.hasMany(CustodyFile, { foreignKey: 'recordId', as: 'files', onDelete: 'CASCADE' });

// Employee chat
ChatConversation.hasMany(ChatMember, { foreignKey: 'conversationId', as: 'members', onDelete: 'CASCADE' });
ChatMember.belongsTo(ChatConversation, { foreignKey: 'conversationId', as: 'conversation' });
StaffMessage.hasMany(StaffMessageFile, { foreignKey: 'messageId', as: 'files', constraints: false });

// A chat member is an employee or a manager login (Admin), so no FK to employees.
ChatMember.belongsTo(Employee, { foreignKey: 'employeeId', as: 'employee', constraints: false });
ChatConversation.hasMany(ChatMessage, { foreignKey: 'conversationId', as: 'messages', onDelete: 'CASCADE' });
ChatMessage.belongsTo(Employee, { foreignKey: 'senderId', as: 'sender', constraints: false });
ChatConversation.hasMany(ChatFile, { foreignKey: 'conversationId', as: 'files', onDelete: 'CASCADE' });

// Media design requests (طلب تصميم إعلان) — their own line with an event log
MediaRequest.belongsTo(Employee, { foreignKey: 'employeeId', as: 'author' });
MediaRequest.hasMany(MediaRequestEvent, { foreignKey: 'requestId', as: 'events', onDelete: 'CASCADE' });
MediaRequestEvent.belongsTo(MediaRequest, { foreignKey: 'requestId', as: 'request' });
MediaRequest.hasMany(MediaRequestFile, { foreignKey: 'requestId', as: 'files', onDelete: 'CASCADE' });

// Registration Closure relationships
RegistrationClosure.belongsTo(Admin, { foreignKey: 'createdById', as: 'creator', constraints: false });
Admin.hasMany(RegistrationClosure, { foreignKey: 'createdById', as: 'createdClosures' });

// Sync database
const syncDatabase = async () => {
  try {
    // Run migrations for ENUM to VARCHAR conversions
    try {
      // Check if tasks table exists and section column is ENUM, then convert to VARCHAR
      const [taskColumns] = await sequelize.query(
        "SELECT DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tasks' AND COLUMN_NAME = 'section'"
      );
      if (taskColumns.length > 0 && taskColumns[0].DATA_TYPE === 'enum') {
        console.log('🔄 Migrating tasks.section from ENUM to VARCHAR...');
        await sequelize.query('ALTER TABLE tasks MODIFY COLUMN section VARCHAR(255)');
        console.log('✅ tasks.section migrated to VARCHAR successfully.');
      }
    } catch (migrationError) {
      // Table might not exist yet, that's okay
      if (!migrationError.message.includes("doesn't exist")) {
        console.log('Migration note:', migrationError.message);
      }
    }

    // Migrate tasks.status ENUM to include 'uncompleted'
    try {
      const [taskStatusCol] = await sequelize.query(
        "SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tasks' AND COLUMN_NAME = 'status'"
      );
      if (taskStatusCol.length > 0 && !taskStatusCol[0].COLUMN_TYPE.includes('uncompleted')) {
        console.log('🔄 Migrating tasks.status ENUM to include uncompleted...');
        await sequelize.query("ALTER TABLE tasks MODIFY COLUMN status ENUM('pending','in_progress','completed','cancelled','uncompleted') DEFAULT 'pending'");
        console.log('✅ tasks.status ENUM updated successfully.');
      }
    } catch (migrationError) {
      if (!migrationError.message.includes("doesn't exist")) {
        console.log('Migration note:', migrationError.message);
      }
    }

    // Migrate tasks.status ENUM to include 'pending_review'
    try {
      await sequelize.query("ALTER TYPE \"enum_tasks_status\" ADD VALUE IF NOT EXISTS 'pending_review'");
      console.log('✅ tasks.status ENUM includes pending_review.');
    } catch (migrationError) {
      if (!migrationError.message.includes("doesn't exist") && !migrationError.message.includes('already exists')) {
        console.log('Migration note:', migrationError.message);
      }
    }

    // Task assignment workflow: 'overdue' status + acceptance / groups /
    // per-day checks (utils/taskFlow.js). Idempotent.
    try {
      await sequelize.query("ALTER TYPE \"enum_tasks_status\" ADD VALUE IF NOT EXISTS 'overdue'");
      await sequelize.query(`ALTER TABLE tasks
        ADD COLUMN IF NOT EXISTS "groupId" UUID,
        ADD COLUMN IF NOT EXISTS "assignerType" VARCHAR(16),
        ADD COLUMN IF NOT EXISTS "acceptance" VARCHAR(16) NOT NULL DEFAULT 'accepted',
        ADD COLUMN IF NOT EXISTS "responseReason" TEXT,
        ADD COLUMN IF NOT EXISTS "responseNote" TEXT,
        ADD COLUMN IF NOT EXISTS "respondedAt" TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS "employeeCanChangeStatus" BOOLEAN NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS "dayChecks" JSONB NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS "statusNote" TEXT,
        ADD COLUMN IF NOT EXISTS "overdueNotifiedAt" TIMESTAMPTZ`);
    } catch (migrationError) {
      if (!migrationError.message.includes("doesn't exist") && !migrationError.message.includes('does not exist')) {
        console.log('Migration note (tasks workflow):', migrationError.message);
      }
    }

    // Summer FabLab seasons: add seasonId columns to programs,
    // teachers, and students. Idempotent — safe on every boot.
    try {
      await sequelize.query(`ALTER TABLE summer_programs ADD COLUMN IF NOT EXISTS "seasonId" UUID`);
      await sequelize.query(`ALTER TABLE summer_teachers ADD COLUMN IF NOT EXISTS "seasonId" UUID`);
      await sequelize.query(`ALTER TABLE summer_students ADD COLUMN IF NOT EXISTS "seasonId" UUID`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('summer.seasonId migration note:', migrationError.message);
      }
    }

    // Store orders: coupon fields (couponCode, couponPercent,
    // discountAmount) for the discount-coupon flow.
    try {
      await sequelize.query(`ALTER TABLE store_orders ADD COLUMN IF NOT EXISTS "couponCode" VARCHAR(48)`);
      await sequelize.query(`ALTER TABLE store_orders ADD COLUMN IF NOT EXISTS "couponPercent" INTEGER`);
      await sequelize.query(`ALTER TABLE store_orders ADD COLUMN IF NOT EXISTS "discountAmount" DECIMAL(10,2) DEFAULT 0`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('store_orders.coupon fields migration note:', migrationError.message);
      }
    }

    // Store orders: sequential orderNumber column + index. Backfill
    // any existing rows so every historical order gets a number.
    try {
      await sequelize.query(
        `ALTER TABLE store_orders ADD COLUMN IF NOT EXISTS "orderNumber" INTEGER`
      );
      await sequelize.query(
        `UPDATE store_orders so
            SET "orderNumber" = sub.rn
           FROM (
             SELECT "orderId",
                    ROW_NUMBER() OVER (ORDER BY "createdAt") AS rn
               FROM store_orders
              WHERE "orderNumber" IS NULL
           ) sub
          WHERE so."orderId" = sub."orderId"`
      );
      try {
        await sequelize.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS store_orders_number_uniq ON store_orders ("orderNumber")`
        );
      } catch (_) { /* index may already exist */ }
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('store_orders.orderNumber migration note:', migrationError.message);
      }
    }

    // Store orders: payment method (cash / mada / bank transfer, same
    // options as workshops), payment review status and the transfer
    // proof. Existing orders were all cash-on-pickup.
    try {
      await sequelize.query(`ALTER TABLE store_orders ADD COLUMN IF NOT EXISTS "paymentMethod" VARCHAR(24) DEFAULT 'cash'`);
      await sequelize.query(`ALTER TABLE store_orders ADD COLUMN IF NOT EXISTS "paymentStatus" VARCHAR(16) DEFAULT 'pending'`);
      await sequelize.query(`ALTER TABLE store_orders ADD COLUMN IF NOT EXISTS "paymentProof" JSON`);
      await sequelize.query(`ALTER TABLE store_orders ADD COLUMN IF NOT EXISTS "paymentReviewedBy" VARCHAR(255)`);
      await sequelize.query(`ALTER TABLE store_orders ADD COLUMN IF NOT EXISTS "paymentReviewedAt" TIMESTAMP WITH TIME ZONE`);
      // Orders already marked paid count as verified.
      await sequelize.query(`UPDATE store_orders SET "paymentStatus" = 'verified' WHERE "paidAt" IS NOT NULL AND "paymentStatus" = 'pending'`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('store_orders.payment fields migration note:', migrationError.message);
      }
    }

    // Calendar events: ensure the customCategory column exists so
    // "أخرى / Other" events can carry a free-text label.
    try {
      await sequelize.query(
        `ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS "customCategory" VARCHAR(64)`
      );
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('calendar_events.customCategory migration note:', migrationError.message);
      }
    }

    // FabLab visits booked from admin-opened slots: supervisor job,
    // instructors list, slot link; national ID + purpose became optional.
    try {
      await sequelize.query(`ALTER TABLE fablab_visits ADD COLUMN IF NOT EXISTS "supervisorJob" VARCHAR(255)`);
      await sequelize.query(`ALTER TABLE fablab_visits ADD COLUMN IF NOT EXISTS "instructors" JSON`);
      await sequelize.query(`ALTER TABLE fablab_visits ADD COLUMN IF NOT EXISTS "slotId" UUID`);
      await sequelize.query(`ALTER TABLE fablab_visits ALTER COLUMN "nationalId" DROP NOT NULL`);
      await sequelize.query(`ALTER TABLE fablab_visits ALTER COLUMN "purpose" DROP NOT NULL`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('fablab_visits slot fields migration note:', migrationError.message);
      }
    }

    // FabLab visit slots: the employee responsible for the visit.
    try {
      await sequelize.query(`ALTER TABLE fablab_visit_slots ADD COLUMN IF NOT EXISTS "responsibleEmployeeId" UUID`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('fablab_visit_slots.responsibleEmployeeId migration note:', migrationError.message);
      }
    }

    // FabLab visits: ensure the sequential visitNumber column exists and
    // backfill any pre-existing rows so every visit has a number.
    try {
      await sequelize.query(
        `ALTER TABLE fablab_visits ADD COLUMN IF NOT EXISTS "visitNumber" INTEGER`
      );
      await sequelize.query(
        `UPDATE fablab_visits fv
            SET "visitNumber" = sub.rn
           FROM (
             SELECT "visitId",
                    ROW_NUMBER() OVER (ORDER BY "createdAt") AS rn
               FROM fablab_visits
              WHERE "visitNumber" IS NULL
           ) sub
          WHERE fv."visitId" = sub."visitId"`
      );
      try {
        await sequelize.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS fablab_visits_number_uniq ON fablab_visits ("visitNumber")`
        );
      } catch (_) { /* index may already exist */ }
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('fablab_visits.visitNumber migration note:', migrationError.message);
      }
    }

    // Add the two new FabLab sections to every ENUM that hard-codes the
    // section list: registrations, section_availabilities, summer_programs.
    // Idempotent thanks to IF NOT EXISTS.
    try {
      await sequelize.query("ALTER TYPE \"enum_registrations_fablabSection\" ADD VALUE IF NOT EXISTS 'CNC Metal'");
      await sequelize.query("ALTER TYPE \"enum_registrations_fablabSection\" ADD VALUE IF NOT EXISTS 'UV Printing and Sticker Making'");
    } catch (migrationError) {
      if (!migrationError.message.includes("doesn't exist") && !migrationError.message.includes('already exists')) {
        console.log('registrations.fablabSection ENUM migration note:', migrationError.message);
      }
    }
    try {
      await sequelize.query("ALTER TYPE \"enum_section_availabilities_section\" ADD VALUE IF NOT EXISTS 'CNC Metal'");
      await sequelize.query("ALTER TYPE \"enum_section_availabilities_section\" ADD VALUE IF NOT EXISTS 'UV Printing and Sticker Making'");
    } catch (migrationError) {
      if (!migrationError.message.includes("doesn't exist") && !migrationError.message.includes('already exists')) {
        console.log('SectionAvailabilities.section ENUM migration note:', migrationError.message);
      }
    }
    try {
      await sequelize.query("ALTER TYPE \"enum_summer_programs_fablabSection\" ADD VALUE IF NOT EXISTS 'CNC Metal'");
      await sequelize.query("ALTER TYPE \"enum_summer_programs_fablabSection\" ADD VALUE IF NOT EXISTS 'UV Printing and Sticker Making'");
    } catch (migrationError) {
      if (!migrationError.message.includes("doesn't exist") && !migrationError.message.includes('already exists')) {
        console.log('summer_programs.fablabSection ENUM migration note:', migrationError.message);
      }
    }

    // Migrate manager_todos.status ENUM to include 'in_progress' and 'cancelled'
    try {
      const [todoStatusCol] = await sequelize.query(
        "SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'manager_todos' AND COLUMN_NAME = 'status'"
      );
      if (todoStatusCol.length > 0 && !todoStatusCol[0].COLUMN_TYPE.includes('in_progress')) {
        console.log('🔄 Migrating manager_todos.status ENUM to include in_progress and cancelled...');
        await sequelize.query("ALTER TABLE manager_todos MODIFY COLUMN status ENUM('pending','in_progress','completed','cancelled') DEFAULT 'pending'");
        console.log('✅ manager_todos.status ENUM updated successfully.');
      }
    } catch (migrationError) {
      if (!migrationError.message.includes("doesn't exist")) {
        console.log('Migration note:', migrationError.message);
      }
    }

    // «جلسات مع المدير»: the beneficiary's reminders and the messages log.
    try {
      await sequelize.query('ALTER TABLE manager_sessions ADD COLUMN IF NOT EXISTS "guestRemindDayAt" TIMESTAMPTZ');
      await sequelize.query('ALTER TABLE manager_sessions ADD COLUMN IF NOT EXISTS "guestRemindHourAt" TIMESTAMPTZ');
      await sequelize.query(`ALTER TABLE manager_sessions ADD COLUMN IF NOT EXISTS "messages" JSON DEFAULT '[]'::json`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) console.log('manager_sessions reminders migration note:', migrationError.message);
    }

    // Sequelize's sync({ alter: true }) is unreliable at adding JSON
    // columns on Postgres, so we explicitly add SummerProgram.teacherIds
    // if it's missing. Idempotent — safe to run on every boot.
    try {
      await sequelize.query(
        `ALTER TABLE summer_programs ADD COLUMN IF NOT EXISTS "teacherIds" JSON DEFAULT '[]'::json`
      );
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('summer_programs.teacherIds migration note:', migrationError.message);
      }
    }

    // Same story for the per-program color column.
    try {
      await sequelize.query(
        `ALTER TABLE summer_programs ADD COLUMN IF NOT EXISTS "color" VARCHAR(20)`
      );
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('summer_programs.color migration note:', migrationError.message);
      }
    }

    // Employees can now work in multiple FabLab sections. Add the JSON
    // array column + backfill it from the legacy single `section`.
    try {
      await sequelize.query(
        `ALTER TABLE employees ADD COLUMN IF NOT EXISTS "sections" JSON DEFAULT '[]'::json`
      );
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('employees.sections migration note:', migrationError.message);
      }
    }
    try {
      const [rows] = await sequelize.query(
        `UPDATE employees
            SET "sections" = json_build_array("section")
          WHERE "section" IS NOT NULL
            AND ("sections" IS NULL OR "sections"::text = '[]')
        RETURNING "employeeId"`
      );
      if (Array.isArray(rows) && rows.length > 0) {
        console.log(`👥 Backfilled sections[] on ${rows.length} employee(s).`);
      }
    } catch (backfillError) {
      if (!/does not exist/i.test(backfillError.message)) {
        console.log('employees.sections backfill note:', backfillError.message);
      }
    }

    // One-shot backfill: link volunteers whose names appear in some
    // program's sectionVolunteers JSON array but whose summerProgramId
    // is still NULL. Idempotent — only touches unlinked volunteers, so
    // it never clobbers a manual link done via the Volunteers tab.
    // Runs every boot but is a no-op once the data is aligned.
    try {
      const [rows] = await sequelize.query(
        `UPDATE volunteers v
            SET "summerProgramId" = sub.program_id
           FROM (
             SELECT p."programId" AS program_id,
                    jsonb_array_elements_text(p."sectionVolunteers"::jsonb) AS vname
               FROM summer_programs p
              WHERE p."isActive" = true
                AND p."sectionVolunteers" IS NOT NULL
                AND jsonb_typeof(p."sectionVolunteers"::jsonb) = 'array'
           ) sub
          WHERE v.name = sub.vname
            AND v."summerProgramId" IS NULL
        RETURNING v."volunteerId"`
      );
      if (Array.isArray(rows) && rows.length > 0) {
        console.log(`👥 Backfilled ${rows.length} volunteer link(s) from sectionVolunteers.`);
      }
    } catch (backfillError) {
      if (!/does not exist/i.test(backfillError.message)) {
        console.log('volunteers.summerProgramId backfill note:', backfillError.message);
      }
    }

    // Profile photo + national-ID photo columns for the three types
    // that carry a printable QR ID card. Adds both fields on every
    // boot so an admin can upload the ID scan and the portrait
    // separately.
    try {
      await sequelize.query(
        `ALTER TABLE trainer_assistants ADD COLUMN IF NOT EXISTS "nationalIdPhoto" TEXT`
      );
      await sequelize.query(
        `ALTER TABLE trainer_assistants ADD COLUMN IF NOT EXISTS "profilePhoto" TEXT`
      );
      await sequelize.query(
        `ALTER TABLE volunteers ADD COLUMN IF NOT EXISTS "profilePhoto" TEXT`
      );
      await sequelize.query(
        `ALTER TABLE fablab_staff ADD COLUMN IF NOT EXISTS "profilePhoto" TEXT`
      );
      // FabLab staff attendance gets overtime annotation fields —
      // reason (why they stayed late) + approvedBy (which manager
      // signed off). Both are set later via the overtime admin UI.
      await sequelize.query(
        `ALTER TABLE fablab_staff_attendance ADD COLUMN IF NOT EXISTS "reason" TEXT`
      );
      await sequelize.query(
        `ALTER TABLE fablab_staff_attendance ADD COLUMN IF NOT EXISTS "approvedBy" VARCHAR(255)`
      );
      // Overtime approval workflow. Existing rows default to
      // 'approved' so anything historical stays printable — only
      // NEW requests go through the manager approval flow.
      await sequelize.query(
        `ALTER TABLE overtime_requests ADD COLUMN IF NOT EXISTS "approvalStatus" VARCHAR(16) DEFAULT 'approved'`
      );
      await sequelize.query(
        `ALTER TABLE overtime_requests ADD COLUMN IF NOT EXISTS "approvalToken" UUID`
      );
      await sequelize.query(
        `ALTER TABLE overtime_requests ADD COLUMN IF NOT EXISTS "managerEmail" VARCHAR(255)`
      );
      await sequelize.query(
        `ALTER TABLE overtime_requests ADD COLUMN IF NOT EXISTS "sentForApprovalAt" TIMESTAMP WITH TIME ZONE`
      );
      await sequelize.query(
        `ALTER TABLE overtime_requests ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP WITH TIME ZONE`
      );
      await sequelize.query(
        `ALTER TABLE overtime_requests ADD COLUMN IF NOT EXISTS "rejectedAt" TIMESTAMP WITH TIME ZONE`
      );
      await sequelize.query(
        `ALTER TABLE overtime_requests ADD COLUMN IF NOT EXISTS "managerNote" TEXT`
      );
      // Free-text overtime details printed on the سند under a
      // dedicated row (separate from the general admin `note`).
      await sequelize.query(
        `ALTER TABLE overtime_requests ADD COLUMN IF NOT EXISTS "sanadDetails" TEXT`
      );
      try {
        await sequelize.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS overtime_approval_token_uniq ON overtime_requests ("approvalToken")`
        );
      } catch (_) { /* index may already exist */ }
      // Workshop student per-scan timestamps so the unified attendance
      // board can render the actual scan time next to each student.
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "attendanceScans" JSONB DEFAULT '[]'::jsonb`
      );
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('profilePhoto columns migration note:', migrationError.message);
      }
    }

    // Volunteer opportunities gain an optional daily time window so
    // the QR check-out can auto-mark attendance across a volunteer's
    // multiple chances on the same day.
    try {
      await sequelize.query(
        `ALTER TABLE volunteer_opportunities ADD COLUMN IF NOT EXISTS "dailyStartTime" VARCHAR(5)`
      );
      await sequelize.query(
        `ALTER TABLE volunteer_opportunities ADD COLUMN IF NOT EXISTS "dailyEndTime" VARCHAR(5)`
      );
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('volunteer_opportunities.dailyTime migration note:', migrationError.message);
      }
    }

    // Trainer assignments gain the per-day attendance log so admins
    // can mark attended days, hours, and task descriptions from the
    // shared AttendanceLog component (same UX as volunteer chances).
    try {
      await sequelize.query(
        `ALTER TABLE trainer_assignments ADD COLUMN IF NOT EXISTS "attendanceDays" JSON DEFAULT '[]'::json`
      );
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('trainer_assignments.attendanceDays migration note:', migrationError.message);
      }
    }

    // Public share fields on volunteers. Sequelize's sync({ alter: true })
    // won't add a UNIQUE UUID column reliably, so we add the columns
    // ourselves and backfill shareToken for any existing rows before
    // enforcing NOT NULL / UNIQUE.
    try {
      await sequelize.query(
        `ALTER TABLE volunteers ADD COLUMN IF NOT EXISTS "driveUrl" TEXT`
      );
      await sequelize.query(
        `ALTER TABLE volunteers ADD COLUMN IF NOT EXISTS "shareEnabled" BOOLEAN DEFAULT false`
      );
      await sequelize.query(
        `ALTER TABLE volunteers ADD COLUMN IF NOT EXISTS "shareToken" UUID`
      );
      await sequelize.query(
        `ALTER TABLE volunteers ADD COLUMN IF NOT EXISTS "shareFromDate" DATE`
      );
      await sequelize.query(
        `ALTER TABLE volunteers ADD COLUMN IF NOT EXISTS "shareToDate" DATE`
      );
      await sequelize.query(
        `UPDATE volunteers SET "shareToken" = gen_random_uuid() WHERE "shareToken" IS NULL`
      );
      // Best-effort — index/constraint may already exist from a prior boot.
      try {
        await sequelize.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS volunteers_share_token_uniq ON volunteers ("shareToken")`
        );
      } catch (_) { /* ignore duplicate-index race */ }
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('volunteers.share fields migration note:', migrationError.message);
      }
    }

    // Backfill: for any program that still has the legacy single
    // teacherId set but an empty teacherIds array, seed the array from
    // the single field so existing programs render correctly under the
    // new multi-teacher UI.
    try {
      await sequelize.query(
        `UPDATE summer_programs
            SET "teacherIds" = json_build_array("teacherId")
          WHERE "teacherId" IS NOT NULL
            AND ("teacherIds" IS NULL OR "teacherIds"::text = '[]')`
      );
    } catch (backfillError) {
      if (!/does not exist/i.test(backfillError.message)) {
        console.log('summer_programs.teacherIds backfill note:', backfillError.message);
      }
    }

    // Soft delete for training kits (paranoid). Explicit so the column
    // exists before the model starts filtering on it.
    try {
      await sequelize.query(`ALTER TABLE training_kits ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('training_kits.deletedAt migration note:', migrationError.message);
      }
    }

    // Workspace bookings gained a team (members JSON) after the table
    // was first created.
    try {
      await sequelize.query(`ALTER TABLE workspace_requests ADD COLUMN IF NOT EXISTS "members" JSON NOT NULL DEFAULT '[]'::json`);
      await sequelize.query(`ALTER TABLE workspace_requests ADD COLUMN IF NOT EXISTS "history" JSON NOT NULL DEFAULT '[]'::json`);
      await sequelize.query(`ALTER TABLE workspace_requests ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('workspace_requests.members migration note:', migrationError.message);
      }
    }

    // 3D printing discount codes on requests.
    try {
      await sequelize.query(`ALTER TABLE print3d_requests ADD COLUMN IF NOT EXISTS "couponCode" VARCHAR(32)`);
      await sequelize.query(`ALTER TABLE print3d_requests ADD COLUMN IF NOT EXISTS "discountPercent" INTEGER`);
      await sequelize.query(`ALTER TABLE print3d_requests ADD COLUMN IF NOT EXISTS "discountAmount" DECIMAL(10,2)`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('print3d_requests.coupon migration note:', migrationError.message);
      }
    }

    // Training kits: who holds a just-sent kit's review (PM or manager).
    try {
      await sequelize.query(`ALTER TABLE training_kits ADD COLUMN IF NOT EXISTS "reviewLockBy" VARCHAR(10)`);
      await sequelize.query(`ALTER TABLE training_kits ADD COLUMN IF NOT EXISTS "reviewLockName" VARCHAR(200)`);
      await sequelize.query(`ALTER TABLE training_kits ADD COLUMN IF NOT EXISTS "reviewLockAt" TIMESTAMP WITH TIME ZONE`);
      await sequelize.query(`ALTER TABLE training_kits ADD COLUMN IF NOT EXISTS "reviewLockVia" VARCHAR(200)`);
      // «سحب الاعتماد» (withdrawn approvals)
      await sequelize.query(`ALTER TABLE training_kits ADD COLUMN IF NOT EXISTS "withdrawal" JSON`);
      // Levels (مستويات الحقيبة) and the kit's chosen reviewer.
      await sequelize.query(`ALTER TABLE training_kits ADD COLUMN IF NOT EXISTS "parentKitId" UUID`);
      await sequelize.query(`ALTER TABLE training_kits ADD COLUMN IF NOT EXISTS "levelNo" INTEGER`);
      await sequelize.query(`ALTER TABLE training_kits ADD COLUMN IF NOT EXISTS "levelTopic" VARCHAR(30)`);
      await sequelize.query(`ALTER TABLE training_kits ADD COLUMN IF NOT EXISTS "levelName" VARCHAR(150)`);
      await sequelize.query(`ALTER TABLE training_kits ADD COLUMN IF NOT EXISTS "groupNumber" INTEGER`);
      await sequelize.query(`ALTER TABLE training_kits ADD COLUMN IF NOT EXISTS "groupReviewBy" VARCHAR(10)`);
      await sequelize.query(`ALTER TABLE training_kits ADD COLUMN IF NOT EXISTS "groupReviewName" VARCHAR(200)`);
      await sequelize.query(`ALTER TABLE training_kit_versions ADD COLUMN IF NOT EXISTS "withdrawnAt" TIMESTAMP WITH TIME ZONE`);
      await sequelize.query(`ALTER TABLE training_kit_versions ADD COLUMN IF NOT EXISTS "withdrawnBy" VARCHAR(255)`);
      await sequelize.query(`ALTER TABLE training_kit_versions ADD COLUMN IF NOT EXISTS "withdrawComment" TEXT`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('training_kits.reviewLock migration note:', migrationError.message);
      }
    }

    // FabLab forms: certificate settings (admin «الشهادات»).
    try {
      await sequelize.query(`ALTER TABLE fab_forms ADD COLUMN IF NOT EXISTS "certificate" JSON`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('fab_forms.certificate migration note:', migrationError.message);
      }
    }

    // Patent consultations turned into projects to execute.
    try {
      await sequelize.query(`ALTER TABLE consultations ADD COLUMN IF NOT EXISTS "projectRequestId" UUID`);
      await sequelize.query(`ALTER TABLE consultations ADD COLUMN IF NOT EXISTS "projectAt" TIMESTAMPTZ`);
      await sequelize.query(`ALTER TABLE consultations ADD COLUMN IF NOT EXISTS "projectNote" TEXT`);
      await sequelize.query(`ALTER TABLE consultations ADD COLUMN IF NOT EXISTS "projectBy" VARCHAR(200)`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('consultations.project migration note:', migrationError.message);
      }
    }

    // Project support: sent with the registration code (priority) + who decided.
    try {
      await sequelize.query(`ALTER TABLE project_support_requests ADD COLUMN IF NOT EXISTS "withCode" BOOLEAN NOT NULL DEFAULT false`);
      await sequelize.query(`ALTER TABLE project_support_requests ADD COLUMN IF NOT EXISTS "decidedByRole" VARCHAR(16)`);
      // The execution plan (دعم تنفيذ المشاريع).
      await sequelize.query(`ALTER TABLE project_support_requests ADD COLUMN IF NOT EXISTS "followPlan" JSON`);
      await sequelize.query(`ALTER TABLE project_support_requests ADD COLUMN IF NOT EXISTS "followPlanHistory" JSON`);
      await sequelize.query(`ALTER TABLE project_support_requests ADD COLUMN IF NOT EXISTS "followPlanNote" TEXT`);
      await sequelize.query(`ALTER TABLE project_support_requests ADD COLUMN IF NOT EXISTS "followPlanApprovedAt" TIMESTAMPTZ`);
      await sequelize.query(`ALTER TABLE project_support_requests ADD COLUMN IF NOT EXISTS "followPlanApprovedBy" VARCHAR(200)`);
      // Turned into a project from a patent consultation.
      await sequelize.query(`ALTER TABLE project_support_requests ADD COLUMN IF NOT EXISTS "source" VARCHAR(16)`);
      await sequelize.query(`ALTER TABLE project_support_requests ADD COLUMN IF NOT EXISTS "sourceConsultationId" UUID`);
      await sequelize.query(`ALTER TABLE project_support_requests ADD COLUMN IF NOT EXISTS "sourceRef" VARCHAR(20)`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) console.log('project_support_requests migration note:', migrationError.message);
    }
    // The manager's signature on the handover form (products; optional on projects).
    try {
      await sequelize.query(`ALTER TABLE project_handovers ADD COLUMN IF NOT EXISTS "managerSignature" TEXT`);
      await sequelize.query(`ALTER TABLE project_handovers ADD COLUMN IF NOT EXISTS "managerSignedAt" TIMESTAMPTZ`);
      await sequelize.query(`ALTER TABLE project_handovers ADD COLUMN IF NOT EXISTS "managerSignedBy" VARCHAR(200)`);
      // A standalone form — no project or product request behind it.
      await sequelize.query(`ALTER TABLE project_handovers ADD COLUMN IF NOT EXISTS "standalone" BOOLEAN NOT NULL DEFAULT false`);
      await sequelize.query(`ALTER TABLE project_handovers ADD COLUMN IF NOT EXISTS "subject" JSON`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('project_support_requests.withCode migration note:', migrationError.message);
      }
    }

    // Tasks only the assigner closes: the employee's own progress report.
    try {
      await sequelize.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS "employeeProgress" VARCHAR(16)`);
      await sequelize.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS "employeeProgressAt" TIMESTAMP WITH TIME ZONE`);
      await sequelize.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS "employeeProgressNote" TEXT`);
      await sequelize.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS "completionReturnNote" TEXT`);
      await sequelize.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS "completionReturnedAt" TIMESTAMP WITH TIME ZONE`);
      await sequelize.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS "leadRemindedAt" TIMESTAMP WITH TIME ZONE`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('tasks.employeeProgress migration note:', migrationError.message);
      }
    }

    // Online consultations from the registration form, and the meetings' reminder.
    try {
      await sequelize.query(`ALTER TABLE registrations ADD COLUMN IF NOT EXISTS "onlineMeetingId" UUID`);
      await sequelize.query(`ALTER TABLE registrations ADD COLUMN IF NOT EXISTS "decidedBy" VARCHAR(255)`);
      await sequelize.query(`ALTER TABLE registrations ADD COLUMN IF NOT EXISTS "decidedAt" TIMESTAMP WITH TIME ZONE`);
      await sequelize.query(`ALTER TABLE online_meetings ADD COLUMN IF NOT EXISTS "reminderSentAt" TIMESTAMP WITH TIME ZONE`);
      // 3D printing quote: print time + expected ready date; delivery proof of an assignment.
      await sequelize.query(`ALTER TABLE print3d_requests ADD COLUMN IF NOT EXISTS "printHours" DECIMAL(6,2)`);
      await sequelize.query(`ALTER TABLE print3d_requests ADD COLUMN IF NOT EXISTS "readyBy" DATE`);
      await sequelize.query(`ALTER TABLE service_assignments ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMP WITH TIME ZONE`);
      await sequelize.query(`ALTER TABLE service_assignments ADD COLUMN IF NOT EXISTS "deliveryNote" TEXT`);
      await sequelize.query(`ALTER TABLE service_assignments ADD COLUMN IF NOT EXISTS "deliveryProofs" JSON`);
      // Follow-up files attached to an invoice / a signed finance request (not an entry).
      await sequelize.query(`ALTER TABLE project_followup_files ADD COLUMN IF NOT EXISTS "attachedTo" VARCHAR(60)`);
      await sequelize.query(`ALTER TABLE platform_years ADD COLUMN IF NOT EXISTS "meta" JSON`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('meeting columns migration note:', migrationError.message);
      }
    }

    // Borrowing: the review chain (section → manager → admin) and its photos.
    try {
      await sequelize.query(`ALTER TABLE borrowings ALTER COLUMN "componentPhotoBefore" DROP NOT NULL`);
      for (const [col, type] of [['stage', 'VARCHAR(12)'], ['items', 'JSON'], ['photoCount', 'INTEGER NOT NULL DEFAULT 0'],
        ['sectionDecidedBy', 'VARCHAR(200)'], ['sectionDecidedAt', 'TIMESTAMP WITH TIME ZONE'], ['sectionNote', 'TEXT'],
        ['managerDecidedBy', 'VARCHAR(200)'], ['managerDecidedAt', 'TIMESTAMP WITH TIME ZONE'], ['managerNote', 'TEXT'],
        ['handedOverBy', 'VARCHAR(200)'], ['handedOverAt', 'TIMESTAMP WITH TIME ZONE'], ['handoverNote', 'TEXT'],
        ['returnedByName', 'VARCHAR(200)'], ['returnedAt', 'TIMESTAMP WITH TIME ZONE'], ['returnNote', 'TEXT'],
        ['rejectedStage', 'VARCHAR(12)'], ['rejectionReason', 'TEXT'], ['events', 'JSON']]) {
        // eslint-disable-next-line no-await-in-loop
        await sequelize.query(`ALTER TABLE borrowings ADD COLUMN IF NOT EXISTS "${col}" ${type}`);
      }
      // Requests of the first version (no stage): waiting ones start at
      // the section; «approved» then meant handed over.
      await sequelize.query(`UPDATE borrowings SET stage = CASE
          WHEN status = 'pending' THEN 'section'
          WHEN status IN ('approved', 'borrowed', 'overdue') THEN 'out'
          ELSE 'closed' END,
        status = CASE WHEN status = 'approved' THEN 'borrowed' ELSE status END
        WHERE stage IS NULL`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('borrowings review-chain migration note:', migrationError.message);
      }
    }

    // Section closures set by the section's employees (no admin row).
    try {
      await sequelize.query('ALTER TABLE "section_availabilities" ALTER COLUMN "createdById" DROP NOT NULL');
      await sequelize.query('ALTER TABLE "section_availabilities" ADD COLUMN IF NOT EXISTS "createdByEmployeeId" UUID');
      await sequelize.query('ALTER TABLE "section_availabilities" ADD COLUMN IF NOT EXISTS "createdByName" VARCHAR(150)');
      await sequelize.query('ALTER TABLE "section_availabilities" ADD COLUMN IF NOT EXISTS "reactivatedByName" VARCHAR(150)');
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('section closures migration note:', migrationError.message);
      }
    }

    // The 3-day review window of registrations and consultations.
    try {
      await sequelize.query('ALTER TABLE "registrations" ADD COLUMN IF NOT EXISTS "autoReminderAt" TIMESTAMP WITH TIME ZONE');
      await sequelize.query('ALTER TABLE "registrations" ADD COLUMN IF NOT EXISTS "autoAccepted" BOOLEAN NOT NULL DEFAULT false');
      await sequelize.query('ALTER TABLE "consultations" ADD COLUMN IF NOT EXISTS "autoReminderAt" TIMESTAMP WITH TIME ZONE');
      await sequelize.query('ALTER TABLE "consultations" ADD COLUMN IF NOT EXISTS "autoAccepted" BOOLEAN NOT NULL DEFAULT false');
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('auto-accept columns migration note:', migrationError.message);
      }
    }

    // Per-member «كتم الإشعارات» of a chat conversation.
    try {
      await sequelize.query(`ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS "muted" BOOLEAN NOT NULL DEFAULT false`);
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('chat_members.muted migration note:', migrationError.message);
      }
    }

    await sequelize.sync({ alter: true });
    console.log('✅ Database synchronized successfully.');

    // Invoices read automatically: the vendor's VAT number, the lines, the audit.
    try {
      await sequelize.query(`ALTER TABLE project_invoices ADD COLUMN IF NOT EXISTS "vendorTaxNumber" VARCHAR(20)`);
      await sequelize.query(`ALTER TABLE project_invoices ADD COLUMN IF NOT EXISTS "items" JSON`);
      await sequelize.query(`ALTER TABLE project_invoices ADD COLUMN IF NOT EXISTS "aiExtract" JSON`);
    } catch (migrationError) {
      console.log('project_invoices AI columns migration note:', migrationError.message);
    }

    // Registrations: the reason given when accepting.
    try {
      await sequelize.query(`ALTER TABLE registrations ADD COLUMN IF NOT EXISTS "approvalReason" TEXT`);
    } catch (migrationError) {
      console.log('registrations.approvalReason migration note:', migrationError.message);
    }

    // Automatic points: one per completed item (utils/autoPoints.js).
    try {
      await sequelize.query(`ALTER TABLE ratings ADD COLUMN IF NOT EXISTS "sourceKey" VARCHAR(80)`);
      await sequelize.query(`CREATE UNIQUE INDEX IF NOT EXISTS ratings_source_key_unique ON ratings ("sourceKey") WHERE "sourceKey" IS NOT NULL`);
    } catch (migrationError) {
      console.log('ratings.sourceKey migration note:', migrationError.message);
    }

    // Chat members can be the manager (an Admin), not only employees:
    // drop the foreign key chat_members.employeeId → employees made by
    // the first version of the chat.
    try {
      await sequelize.query(`
        DO $$ DECLARE r record; BEGIN
          FOR r IN SELECT con.conname FROM pg_constraint con
                     JOIN pg_class rel ON rel.oid = con.conrelid
                     JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = ANY(con.conkey)
                    WHERE rel.relname = 'chat_members' AND con.contype = 'f' AND att.attname = 'employeeId'
          LOOP EXECUTE format('ALTER TABLE chat_members DROP CONSTRAINT %I', r.conname); END LOOP;
        END $$;`);
    } catch (migrationError) {
      console.log('chat_members FK migration note:', migrationError.message);
    }

    // Print3D requests: add the multi-file `files` JSON column and
    // backfill it from the legacy single-file columns for any existing
    // rows so old submissions keep working with the new admin UI.
    try {
      await sequelize.query(
        `ALTER TABLE print3d_requests ADD COLUMN IF NOT EXISTS "files" JSON NOT NULL DEFAULT '[]'::json`
      );
      await sequelize.query(
        `UPDATE print3d_requests
            SET "files" = json_build_array(
              json_build_object(
                'fileName', "fileName",
                'fileType', "fileType",
                'fileSize', "fileSize",
                'fileData', "fileData"
              )
            )
          WHERE ("files" IS NULL OR "files"::text = '[]')
            AND "fileName" IS NOT NULL
            AND "fileData" IS NOT NULL`
      );
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('print3d_requests.files migration note:', migrationError.message);
      }
    }

    // Print3D settings: make sure "zip" is in the supported file list
    // for existing installs whose seed row predates zip support.
    try {
      const row = await Settings.findByPk('print3d_supported_files');
      if (row && Array.isArray(row.value) && !row.value.includes('zip')) {
        await Settings.upsert({
          key: 'print3d_supported_files',
          value: [...row.value, 'zip']
        });
      }
    } catch (e) { /* settings migration best-effort */ }

    // Institution-support: new arrays for registration paperwork,
    // chat screenshots, and Google Form results. Older rows default
    // to [].
    try {
      await sequelize.query(
        `ALTER TABLE institution_projects ADD COLUMN IF NOT EXISTS "registrationFiles" JSON NOT NULL DEFAULT '[]'::json`
      );
      await sequelize.query(
        `ALTER TABLE institution_projects ADD COLUMN IF NOT EXISTS "chatScreenshots" JSON NOT NULL DEFAULT '[]'::json`
      );
      await sequelize.query(
        `ALTER TABLE institution_projects ADD COLUMN IF NOT EXISTS "googleFormResults" JSON NOT NULL DEFAULT '[]'::json`
      );
      // AI-generated executive summary cache columns.
      await sequelize.query(
        `ALTER TABLE institution_projects ADD COLUMN IF NOT EXISTS "aiSummary" TEXT`
      );
      await sequelize.query(
        `ALTER TABLE institution_projects ADD COLUMN IF NOT EXISTS "aiSummaryGeneratedAt" TIMESTAMP WITH TIME ZONE`
      );
      await sequelize.query(
        `ALTER TABLE institution_projects ADD COLUMN IF NOT EXISTS "aiSummaryModel" VARCHAR(64)`
      );
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('institution_projects file-array migrations note:', migrationError.message);
      }
    }

    // Workshops: education flag + room + registration toggle. All
    // optional so existing rows keep working (isEducation defaults to
    // false, registrationEnabled defaults to true).
    try {
      await sequelize.query(
        `ALTER TABLE workshops ADD COLUMN IF NOT EXISTS "isEducation" BOOLEAN NOT NULL DEFAULT FALSE`
      );
      await sequelize.query(
        `ALTER TABLE workshops ADD COLUMN IF NOT EXISTS "room" VARCHAR(120)`
      );
      await sequelize.query(
        `ALTER TABLE workshops ADD COLUMN IF NOT EXISTS "registrationEnabled" BOOLEAN NOT NULL DEFAULT TRUE`
      );
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('workshops education columns migration note:', migrationError.message);
      }
    }

    // Workshop payment columns — added when paid workshops (bank
    // transfer + mada) went live. All optional so existing free
    // workshops keep working without any change.
    try {
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "paymentMethod" VARCHAR(24)`
      );
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "paymentAmount" DECIMAL(10,2)`
      );
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "paymentProof" JSON`
      );
      // Age verification from the ID photo (non-education workshops).
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "birthDate" DATE`
      );
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "birthDateHijri" VARCHAR(10)`
      );
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "idPhoto" JSON`
      );
      // Admin "open as an exception" past the automatic registration cut-off.
      await sequelize.query(
        `ALTER TABLE workshops ADD COLUMN IF NOT EXISTS "registrationForceOpen" BOOLEAN NOT NULL DEFAULT false`
      );
      // Post-workshop survey (required before the certificate).
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "surveyResponse" JSON`
      );
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "surveySubmittedAt" TIMESTAMP WITH TIME ZONE`
      );
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "certificateSentAt" TIMESTAMP WITH TIME ZONE`
      );
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "paidAt" TIMESTAMP WITH TIME ZONE`
      );
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "paymentReviewedBy" VARCHAR(255)`
      );
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "paymentReviewedAt" TIMESTAMP WITH TIME ZONE`
      );
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "paymentReviewNote" TEXT`
      );
      // Coupons + terms
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "couponCode" VARCHAR(64)`
      );
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "couponPercent" INTEGER`
      );
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0`
      );
      await sequelize.query(
        `ALTER TABLE workshop_students ADD COLUMN IF NOT EXISTS "termsAcceptedAt" TIMESTAMP WITH TIME ZONE`
      );
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('workshop_students payment columns migration note:', migrationError.message);
      }
    }

    // Employee evaluations: same NOT NULL fix as ratings — system
    // catch-up code creates evaluation rows without an admin id.
    try {
      const [rows] = await sequelize.query(
        `SELECT is_nullable FROM information_schema.columns
          WHERE table_name = 'employee_evaluations' AND column_name = 'createdById'`
      );
      if (rows?.[0]?.is_nullable === 'NO') {
        console.log('🔧 employee_evaluations.createdById is NOT NULL — dropping constraint…');
        await sequelize.query(
          `ALTER TABLE employee_evaluations ALTER COLUMN "createdById" DROP NOT NULL`
        );
        console.log('✅ employee_evaluations.createdById is now nullable.');
      }
    } catch (migrationError) {
      console.log('employee_evaluations.createdById nullability migration ERROR:', migrationError.message);
    }

    // Ratings.createdById: was NOT NULL in older versions of the
    // schema, but the model now allows null so that system-generated
    // ratings (weekly dashboard-activity credits, auto-award on task
    // completion, etc.) can be inserted without a fake admin id.
    // Check the current constraint state and drop it if still NOT
    // NULL. Verbose so we can see the state in pm2 logs.
    try {
      const [rows] = await sequelize.query(
        `SELECT is_nullable FROM information_schema.columns
          WHERE table_name = 'ratings' AND column_name = 'createdById'`
      );
      const isNullable = rows?.[0]?.is_nullable;
      if (isNullable === 'NO') {
        console.log('🔧 ratings.createdById is NOT NULL — dropping constraint…');
        await sequelize.query(
          `ALTER TABLE ratings ALTER COLUMN "createdById" DROP NOT NULL`
        );
        console.log('✅ ratings.createdById is now nullable.');
      } else if (isNullable === 'YES') {
        // Already nullable — nothing to do (idempotent boot).
      } else {
        console.log('ratings.createdById: column lookup returned unexpected value', rows);
      }
    } catch (migrationError) {
      console.log('ratings.createdById nullability migration ERROR:', migrationError.message);
    }

    // Overtime: createdByEmployeeId lets us scope employee-side "my
    // overtime" queries. Legacy admin-created rows leave it null.
    try {
      await sequelize.query(
        `ALTER TABLE overtime_requests ADD COLUMN IF NOT EXISTS "createdByEmployeeId" UUID`
      );
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('overtime_requests.createdByEmployeeId migration note:', migrationError.message);
      }
    }

    // VAT retirement: zero out taxRate/taxAmount on historical store
    // orders and 3D-print requests, and recompute the grand total so
    // customers don't see two different numbers on old vs new
    // invoices. Idempotent — the WHERE clause is a no-op after the
    // first run. Runs before any DDL below so a failure here doesn't
    // block the rest of the migration chain.
    try {
      // Count first so we can log a meaningful number regardless of
      // sequelize's return shape.
      const [[storeStat]] = await sequelize.query(
        `SELECT COUNT(*)::int AS c FROM store_orders WHERE "taxAmount" > 0`
      );
      const storeCount = storeStat?.c || 0;
      if (storeCount > 0) {
        await sequelize.query(
          `UPDATE store_orders
              SET "taxRate" = 0,
                  "taxAmount" = 0,
                  total = ROUND(subtotal - "discountAmount", 2)
            WHERE "taxAmount" > 0`
        );
        console.log(`🧾 VAT retirement: stripped from ${storeCount} store_orders`);
      }
    } catch (migrationError) {
      console.log('store_orders VAT retirement note:', migrationError.message);
    }
    try {
      const [[p3dStat]] = await sequelize.query(
        `SELECT COUNT(*)::int AS c FROM print3d_requests WHERE "taxAmount" > 0`
      );
      const p3dCount = p3dStat?.c || 0;
      if (p3dCount > 0) {
        await sequelize.query(
          `UPDATE print3d_requests
              SET "taxRate" = 0,
                  "taxAmount" = 0,
                  "estimatedCost" = subtotal
            WHERE "taxAmount" > 0`
        );
        console.log(`🧾 VAT retirement: stripped from ${p3dCount} print3d_requests`);
      }
    } catch (migrationError) {
      console.log('print3d_requests VAT retirement note:', migrationError.message);
    }

    // Project support requests: sequential number + unique index +
    // backfill for any legacy rows.
    try {
      await sequelize.query(
        `ALTER TABLE project_support_requests ADD COLUMN IF NOT EXISTS "requestNumber" INTEGER`
      );
      await sequelize.query(
        `UPDATE project_support_requests psr
            SET "requestNumber" = sub.rn
           FROM (
             SELECT "requestId",
                    ROW_NUMBER() OVER (ORDER BY "createdAt") AS rn
               FROM project_support_requests
              WHERE "requestNumber" IS NULL
           ) sub
          WHERE psr."requestId" = sub."requestId"`
      );
      try {
        await sequelize.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS psr_number_uniq ON project_support_requests ("requestNumber")`
        );
      } catch (_) { /* index may already exist */ }
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('project_support_requests migration note:', migrationError.message);
      }
    }

    // Project support requests: single-value supportType column →
    // multi-select supportTypes JSON array. Requesters can now pick
    // several support categories (funding + mentorship, etc.). Legacy
    // string rows get wrapped into a 1-item array so no data is lost.
    try {
      await sequelize.query(
        `ALTER TABLE project_support_requests ADD COLUMN IF NOT EXISTS "supportTypes" JSON DEFAULT '[]'::json`
      );
      // Backfill from the old string column only when the new array is
      // still empty/null AND the old column exists with a value.
      try {
        await sequelize.query(
          `UPDATE project_support_requests
              SET "supportTypes" = json_build_array("supportType")
            WHERE "supportType" IS NOT NULL
              AND trim("supportType") <> ''
              AND ("supportTypes" IS NULL OR "supportTypes"::text = '[]')`
        );
      } catch (_) { /* old column may not exist on fresh installs */ }
      try {
        await sequelize.query(
          `ALTER TABLE project_support_requests DROP COLUMN IF EXISTS "supportType"`
        );
      } catch (_) { /* fine if already gone */ }
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('project_support_requests supportTypes migration note:', migrationError.message);
      }
    }

    // Volunteer opportunity requests: sequential number + unique index.
    try {
      await sequelize.query(
        `ALTER TABLE volunteer_opportunity_requests ADD COLUMN IF NOT EXISTS "requestNumber" INTEGER`
      );
      await sequelize.query(
        `UPDATE volunteer_opportunity_requests vor
            SET "requestNumber" = sub.rn
           FROM (
             SELECT "requestId",
                    ROW_NUMBER() OVER (ORDER BY "createdAt") AS rn
               FROM volunteer_opportunity_requests
              WHERE "requestNumber" IS NULL
           ) sub
          WHERE vor."requestId" = sub."requestId"`
      );
      try {
        await sequelize.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS vor_number_uniq ON volunteer_opportunity_requests ("requestNumber")`
        );
      } catch (_) { /* index may already exist */ }
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('volunteer_opportunity_requests migration note:', migrationError.message);
      }
    }

    // Institution-support projects: sequential projectNumber column +
    // unique index. Backfill any pre-existing rows in insertion order.
    try {
      await sequelize.query(
        `ALTER TABLE institution_projects ADD COLUMN IF NOT EXISTS "projectNumber" INTEGER`
      );
      await sequelize.query(
        `UPDATE institution_projects ip
            SET "projectNumber" = sub.rn
           FROM (
             SELECT "projectId",
                    ROW_NUMBER() OVER (ORDER BY "createdAt") AS rn
               FROM institution_projects
              WHERE "projectNumber" IS NULL
           ) sub
          WHERE ip."projectId" = sub."projectId"`
      );
      try {
        await sequelize.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS institution_projects_number_uniq ON institution_projects ("projectNumber")`
        );
      } catch (_) { /* index may already exist */ }
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('institution_projects.projectNumber migration note:', migrationError.message);
      }
    }

    // Print3D requests: backfill sequential requestNumber for any
    // historical rows that predate the sequential-number column.
    try {
      await sequelize.query(
        `ALTER TABLE print3d_requests ADD COLUMN IF NOT EXISTS "requestNumber" INTEGER`
      );
      await sequelize.query(
        `UPDATE print3d_requests p
            SET "requestNumber" = sub.rn
           FROM (
             SELECT "requestId",
                    ROW_NUMBER() OVER (ORDER BY "createdAt") AS rn
               FROM print3d_requests
              WHERE "requestNumber" IS NULL
           ) sub
          WHERE p."requestId" = sub."requestId"`
      );
      try {
        await sequelize.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS print3d_requests_number_uniq ON print3d_requests ("requestNumber")`
        );
      } catch (_) { /* index may already exist */ }
    } catch (migrationError) {
      if (!/does not exist/i.test(migrationError.message)) {
        console.log('print3d_requests.requestNumber migration note:', migrationError.message);
      }
    }

    // Seed default settings
    await Settings.seedDefaults();

    // Recompute totalHours for existing volunteer opportunities using
    // the new working-days-only rule (Sun-Thu, skip Fri/Sat). Old rows
    // still have totalHours calculated from the full 7-day calendar
    // span, which made the "attended vs expected" ratio look broken.
    // Idempotent: recomputes every row on every boot but only fires
    // when there's a delta to commit (Sequelize .update() no-ops
    // otherwise). Wraps in try/catch so a bad row can't crash boot.
    try {
      const opps = await VolunteerOpportunity.findAll({
        attributes: ['opportunityId', 'startDate', 'endDate', 'dailyHours', 'dailyStartTime', 'dailyEndTime', 'totalHours']
      });
      let fixed = 0;
      for (const o of opps) {
        if (!o.startDate || !o.endDate) continue;
        // If a daily time window is set, IT is the source of truth
        // for per-day hours (form has no explicit dailyHours input,
        // so old rows all have dailyHours = 8 default regardless of
        // window).
        const windowH = VolunteerOpportunity.hoursFromTimeWindow(o.dailyStartTime, o.dailyEndTime);
        const effectiveDailyHours = windowH != null ? windowH : o.dailyHours;
        if (!effectiveDailyHours) continue;
        const workingDays = VolunteerOpportunity.countWorkingDays(o.startDate, o.endDate);
        const expectedTotal = workingDays * effectiveDailyHours;
        const totalDrift = Math.abs((o.totalHours || 0) - expectedTotal) > 0.001;
        const dailyDrift = windowH != null && Math.abs((o.dailyHours || 0) - windowH) > 0.001;
        if (totalDrift || dailyDrift) {
          await sequelize.query(
            `UPDATE volunteer_opportunities SET "totalHours" = :t, "dailyHours" = :d WHERE "opportunityId" = :id`,
            { replacements: { t: expectedTotal, d: effectiveDailyHours, id: o.opportunityId } }
          );
          fixed++;
        }
      }
      if (fixed > 0) {
        console.log(`🗓 Recalculated dailyHours/totalHours (window+working days) for ${fixed} volunteer opportunit${fixed === 1 ? 'y' : 'ies'}.`);
      }
    } catch (backfillErr) {
      console.log('volunteer_opportunities.totalHours backfill note:', backfillErr.message);
    }

    // Auto-complete volunteer opportunities whose endDate has passed
    // (in Asia/Riyadh — matches server elsewhere). Response shapers
    // already promote 'active' → 'completed' on the fly, but keeping
    // the DB in sync means filters / joins / raw queries also see the
    // correct state. Runs on every boot; idempotent.
    const riyadhToday = (() => {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Riyadh',
        year: 'numeric', month: '2-digit', day: '2-digit'
      }).formatToParts(new Date());
      const y = parts.find(p => p.type === 'year').value;
      const m = parts.find(p => p.type === 'month').value;
      const d = parts.find(p => p.type === 'day').value;
      return `${y}-${m}-${d}`;
    })();
    try {
      const [, meta] = await sequelize.query(
        `UPDATE volunteer_opportunities
            SET status = 'completed'
          WHERE status = 'active' AND "endDate" < :today`,
        { replacements: { today: riyadhToday } }
      );
      const rowCount = meta?.rowCount ?? 0;
      if (rowCount > 0) {
        console.log(`✅ Auto-completed ${rowCount} volunteer opportunit${rowCount === 1 ? 'y' : 'ies'} past endDate.`);
      }
    } catch (autoErr) {
      console.log('volunteer_opportunities auto-complete note:', autoErr.message);
    }

    // Same auto-complete for workspaces — a table booking whose
    // (endDate, endTime) is already in the past is treated as
    // completed. Response shapers do this on-the-fly too, but
    // keeping the DB in sync means raw queries / count endpoints
    // also see reality.
    try {
      const [, wsMeta] = await sequelize.query(
        `UPDATE workspaces
            SET status = 'completed'
          WHERE status = 'active'
            AND ("endDate" < :today
              OR ("endDate" = :today AND "endTime" <= (NOW() AT TIME ZONE 'Asia/Riyadh')::time))`,
        { replacements: { today: riyadhToday } }
      );
      const wsCount = wsMeta?.rowCount ?? 0;
      if (wsCount > 0) {
        console.log(`✅ Auto-completed ${wsCount} workspace${wsCount === 1 ? '' : 's'} past end period.`);
      }
    } catch (autoErr) {
      console.log('workspaces auto-complete note:', autoErr.message);
    }

    // Ensure every Mawhba deployment has at least one season. If no
    // seasons exist we create the first season as active and back-fill
    // every existing student to it so nothing loses its roster context
    // after the upgrade.
    try {
      const seasonCount = await MawhbaSeason.count();
      if (seasonCount === 0) {
        const seedYear = require('../utils/platformYear').riyadhYear();
        const season = await MawhbaSeason.create({
          name: `موهبة ${seedYear}`,
          year: seedYear,
          isActive: true
        });
        await MawhbaStudent.update(
          { seasonId: season.seasonId },
          { where: { seasonId: null } }
        );
        console.log(`Seeded default Mawhba season ${seedYear} and back-filled existing students.`);
      }
    } catch (e) {
      console.log('Mawhba season seed note:', e.message);
    }

    // Same story for Summer FabLab — one default season if none exist,
    // back-fill orphan programs / teachers / students to it.
    try {
      const seasonCount = await SummerSeason.count();
      if (seasonCount === 0) {
        const year = require('../utils/platformYear').riyadhYear();
        const season = await SummerSeason.create({
          name: `صيف فاب لاب ${year}`,
          year,
          isActive: true
        });
        await sequelize.query(`UPDATE summer_programs SET "seasonId" = :sid WHERE "seasonId" IS NULL`, { replacements: { sid: season.seasonId } });
        await sequelize.query(`UPDATE summer_teachers SET "seasonId" = :sid WHERE "seasonId" IS NULL`, { replacements: { sid: season.seasonId } });
        await sequelize.query(`UPDATE summer_students SET "seasonId" = :sid WHERE "seasonId" IS NULL`, { replacements: { sid: season.seasonId } });
        console.log(`Seeded default Summer FabLab season ${year} and back-filled existing programs/teachers/students.`);
      }
    } catch (e) {
      console.log('Summer FabLab season seed note:', e.message);
    }
  } catch (error) {
    console.error('❌ Error synchronizing database:', error);
  }
};

module.exports = {
  sequelize,
  testConnection,
  User,
  Registration,
  Admin,
  Employee,
  Task,
  Notification,
  Rating,
  Volunteer,
  VolunteerOpportunity,
  VolunteerRating,
  Worker,
  WorkerOpportunity,
  WorkerRating,
  VolunteerReceipt,
  WorkerReceipt,
  SummerProgram,
  SummerTeacher,
  SummerTeacherRating,
  SummerStudent,
  Intern,
  InternTraining,
  InternRating,
  InternAttendance,
  ManagerTodo,
  ManagerTodoHistory,
  Workspace,
  WorkspaceRating,
  SectionAvailability,
  EliteUser,
  EliteRating,
  EliteCredit,
  EliteTask,
  EliteWork,
  EliteSchedule,
  EliteCourse,
  EliteCourseLesson,
  EliteCourseEnrollment,
  EliteLessonProgress,
  EliteCourseQuiz,
  EliteQuizQuestion,
  EliteQuizAttempt,
  Settings,
  WorkingHoursOverride,
  Borrowing,
  BorrowingFile,
  Education,
  EducationRating,
  EducationStudent,
  EducationAttendance,
  EmployeeEvaluation,
  EmployeeActivity,
  Workshop,
  WorkshopStudent,
  WorkshopCoupon,
  RegistrationClosure,
  MawhbaStudent,
  MawhbaCourseColor,
  MawhbaAttendance,
  MawhbaSeason,
  VolunteerAttendance,
  FablabStaff,
  FablabStaffAttendance,
  OvertimeRequest,
  TrainerAssistant,
  TrainerAssignment,
  TrainerAssistantAttendance,
  Customer,
  Contract,
  SummerStudentAttendance,
  FablabVisit,
  FablabVisitSlot,
  WorkshopTeacher,
  SiteMedia,
  SiteWorkshopArchive,
  SiteStory,
  TalentApplication,
  InternshipOpportunity,
  InternshipApplication,
  SiteContactMessage,
  BeneficiaryFeedback,
  PaymentPage,
  PaymentSubmission,
  PaymentCoupon,
  FabForm,
  FabFormResponse,
  FabFormCheckin,
  CertificateTemplate,
  CertificateBatch,
  WorkspaceRequest,
  WorkspaceDayLog,
  WorkspaceAttendance,
  BeneficiaryAttendance,
  TrainingKit,
  TrainingKitVersion,
  TrainingKitFile,
  ExecutionPlan,
  ExecutionPlanVersion,
  ExecutionPlanFile,
  PlanSession,
  PlanDisruption,
  MonthlyReport,
  MonthlyReportFile,
  WorkshopRequest,
  WorkshopRequestVersion,
  WorkshopRequestFile,
  FinancialRequest,
  FinancialRequestVersion,
  FinancialRequestFile,
  ProductRequest,
  ProductRequestVersion,
  ProductRequestFile,
  MeetingRequest,
  MeetingRequestVersion,
  MeetingRequestFile,
  OnlineMeeting,
  OnlineMeetingGuest,
  Consultation,
  ManagerSession,
  CustodyRecord,
  CustodyFile,
  StaffMessage,
  StaffMessageFile,
  ChatConversation,
  ChatMember,
  ChatMessage,
  ChatFile,
  MediaRequest,
  MediaRequestEvent,
  MediaRequestFile,
  CalendarEvent,
  StoreItem,
  StoreOrder,
  DiscountCoupon,
  StoreCustomer,
  SummerSeason,
  Print3DRequest,
  Print3DCoupon,
  InstitutionProject,
  VolunteerOpportunityRequest,
  ApprovalArchive,
  ProjectSupportRequest,
  ProjectFollowUpEntry,
  ProjectFollowUpFile,
  ProjectFinanceRequest,
  ProjectInvoice,
  ProjectHandover,
  ProductExecution,
  PlatformYear,
  ApiClient,
  ApiAccessLog,
  ProjectSupportQuota,
  ServiceAssignment,
  ServiceAssignmentFile,
  ServiceEvent,
  ExecutiveMessage,
  ExecutiveMessageFile,
  PushSubscription,
  syncDatabase
};
