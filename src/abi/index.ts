import { parseAbi } from "viem";

/** Custom errors from the protocol contracts and OpenZeppelin, so revert reasons can be decoded whichever contract threw. */
export const errorsAbi = parseAbi([
  "error Account__ZA()",
  "error Account__CannotRenounceOwnership()",
  "error Account__InvalidCreditor()",
  "error Account__InsufficientColValue()",
  "error Account__CoreNotActivated()",
  "error Account__NotCreditor()",
  "error Account__LoanMismatch()",
  "error Account__ZeroAmount()",
  "error Account__MarginTooLow()",
  "error Account__InsufficientCoreBalance()",
  "error Account__InLiquidation()",
  "error Creditor__ZA()",
  "error Creditor__DepositCapExceeded()",
  "error Creditor__BorrowCapExceeded()",
  "error Creditor__AvailableAssetsExceeded()",
  "error Creditor__InvalidAccount()",
  "error Creditor__InvalidRepayment()",
  "error Creditor__InsufficientColValue()",
  "error Creditor__NotLiquidatable()",
  "error Creditor__InLiquidation()",
  "error Creditor__NotInLiquidation()",
  "error Creditor__InsufficientLiquidationFunds()",
  "error Creditor__NothingToBridge()",
  "error Creditor__BridgeFirst()",
  "error AccountFactory__AccountExists()",
  "error AccountFactory__InvalidAccount()",
  "error AddressRegistry__NoCreditor()",
  "error CoreWriterLib__EvmAmountTooSmall(uint256 amount)",
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
  "error ERC4626ExceededMaxDeposit(address receiver, uint256 assets, uint256 max)",
  "error ERC4626ExceededMaxWithdraw(address owner, uint256 assets, uint256 max)",
  "error ERC4626ExceededMaxRedeem(address owner, uint256 shares, uint256 max)",
  "error OwnableUnauthorizedAccount(address account)",
  "error SafeERC20FailedOperation(address token)",
]);

export const erc20Abi = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function totalSupply() view returns (uint256)",
]);

export const registryAbi = parseAbi([
  "function accountFactory() view returns (address)",
  "function oracle() view returns (address)",
  "function resolveCreditor(address token) view returns (address)",
]);

export const oracleAbi = parseAbi([
  "function getPriceAndUnit(address token) view returns (uint256 price, uint256 unit)",
]);

export const accountFactoryAbi = [
  ...parseAbi([
    "function createAccount() returns (address)",
    "function accountToUser(address account) view returns (address)",
    "function getAccounts(address user) view returns (address[])",
    "event CreateAccount(address indexed accountOwner, address indexed account)",
  ]),
  ...errorsAbi,
] as const;

/** ERC-4626 pool (Creditor). */
export const creditorAbi = [
  ...parseAbi([
    "function asset() view returns (address)",
    "function totalAssets() view returns (uint256)",
    "function totalDebt() view returns (uint256)",
    "function totalSupply() view returns (uint256)",
    "function availableAssets() view returns (uint256)",
    "function utilization() view returns (uint256)",
    "function interestRateStrategy() view returns (address)",
    "function marketState() view returns (uint256 currentBorrowIndex, uint256 currentBorrowRate, uint40 lastUpdatedTimestamp)",
    "function borrowCap() view returns (uint256)",
    "function depositCap() view returns (uint256)",
    "function ltv() view returns (uint256)",
    "function liquidationThreshold() view returns (uint256)",
    "function liquidationBonus() view returns (uint256)",
    "function balanceOf(address owner) view returns (uint256)",
    "function convertToAssets(uint256 shares) view returns (uint256)",
    "function maxDeposit(address receiver) view returns (uint256)",
    "function maxWithdraw(address owner) view returns (uint256)",
    "function maxRedeem(address owner) view returns (uint256)",
    "function currentDebt(address borrower) view returns (uint256)",
    "function isInLiquidation(address borrower) view returns (bool)",
    "function deposit(uint256 assets, address receiver) returns (uint256 shares)",
    "function withdraw(uint256 assets, address receiver, address owner) returns (uint256 shares)",
    "function redeem(uint256 shares, address receiver, address owner) returns (uint256 assets)",
  ]),
  ...errorsAbi,
] as const;

export const accountAbi = [
  ...parseAbi([
    "function owner() view returns (address)",
    "function loan() view returns (address creditor, address colAsset, uint256 colAmount)",
    "function getHlCoreBalances() view returns (uint256 spotUsdc, int256 perpEquityUsdc)",
    "function freePerp() view returns (uint64)",
    "function CORE_EXIT_WINDOW() view returns (uint256)",
    "function depositCol(address creditor, address colAsset, uint256 amount)",
    "function withdrawCol(address creditor, address colAsset, uint256 amount)",
    "function borrow(address creditor, address debtAsset, uint256 borrowAmount, uint256 marginAmount)",
    "function repay(address debtAsset, uint256 repayAmount)",
    "function depositBorrow(address colAsset, address debtAsset, uint256 colAmount, uint256 borrowAmount, uint256 marginAmount)",
    "function repayWithdraw(address colAsset, address debtAsset, uint256 colAmount, uint256 repayAmount, uint256 marginAmount)",
    "function depositHlCoreMargin(uint256 amount, bool toPerp)",
    "function withdrawPerpToSpot(uint64 amount)",
    "function bridgeHlCoreToEvm(uint256 amount)",
    "function withdrawUsdc(uint256 amount)",
    "function enableTradingOnHlCore(address apiWallet, string apiWalletName)",
    "event Borrowed(address indexed creditor, uint256 borrowAmount, uint256 marginAmount, bool marginToPerp)",
    "event Repaid(address indexed creditor, uint256 amount)",
    "event HlCoreMarginDeposited(uint256 amount, bool toPerp)",
    "event TradingEnabled(address indexed apiWallet, string apiWalletName)",
    "event HlCorePerpToSpot(uint64 amount)",
    "event HlCoreBridgedToEvm(uint256 amount)",
    "event UsdcWithdrawn(address indexed to, uint256 amount)",
  ]),
  ...errorsAbi,
] as const;

export const rateStrategyAbi = parseAbi([
  "function baseRate() view returns (uint256)",
  "function rateSlope1() view returns (uint256)",
  "function rateSlope2() view returns (uint256)",
  "function optimalUsageRatio() view returns (uint256)",
]);
