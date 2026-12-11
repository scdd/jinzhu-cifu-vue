-- 逐帧记录：落格55h、格码52h、灯缓冲48/49/4A(bit=0亮)、计分04h/05h、倍数53h
-- 只在内容变化时写一行，用于分析普通中奖(倍数<10)的灯闪烁节奏
local path = "C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/winblink.txt"
local out = io.open(path,"w")
local m = manager.machine
local cpu = m.devices[":maincpu"]
local idata = cpu.spaces["idata"]
local xdata = cpu.spaces["xdata"]
local k1 = m.ioport.ports[":KEYS1"].fields
local k2 = m.ioport.ports[":KEYS2"].fields
local coin = m.ioport.ports[":P3"].fields["Coin In (投币)"]
local bets={"Bet 1","Bet 2","Bet 3","Bet 4","Bet 5","Bet 6","Bet 7","Bet 8"}
local fr=0
local function rolling()
  local a=xdata:read_u8(0x56); local b=xdata:read_u8(0x57)
  return a==b and (a>>4)==(a&0xF)
end
local coinTbl={}
for i=0,120 do coinTbl[300+i*8]=1; coinTbl[304+i*8]=0 end
local lastStart=-999
local prev=""
emu.register_frame_done(function()
  fr=fr+1
  local cv=coinTbl[fr]; if cv~=nil then coin:set_value(cv) end
  if fr%8==0 then k2["Low (比小)"]:set_value(0); k1["Bet 1"]:set_value(0); k2["Start (开始)"]:set_value(0) end
  if fr%64==0 then k2["Low (比小)"]:set_value(1) end
  if fr-lastStart>60 and rolling() then
    lastStart=fr
  end
  local k=fr-lastStart
  if k>=1 and k<=16 and k%2==1 then k1[bets[((k+1)//2)]]:set_value(1) end
  if k==18 then k2["Start (开始)"]:set_value(1) end
  if fr>1200 then
    local sig=string.format("%02X%02X%02X%02X%02X%02X%02X",
      idata:read_u8(0x55), idata:read_u8(0x52), idata:read_u8(0x53),
      idata:read_u8(0x48), idata:read_u8(0x49), idata:read_u8(0x4A),
      idata:read_u8(0x04))
    if sig~=prev then
      out:write(string.format("%d %02X %02X %02X %02X%02X%02X %02X %02X%02X\n", fr,
        idata:read_u8(0x55), idata:read_u8(0x52), idata:read_u8(0x53),
        idata:read_u8(0x48), idata:read_u8(0x49), idata:read_u8(0x4A),
        idata:read_u8(0x04), xdata:read_u8(0x50), xdata:read_u8(0x51)))
      prev=sig
    end
    if fr%5000==0 then out:flush() end
  end
  if fr>30000 then out:close(); m:exit() end
end)
