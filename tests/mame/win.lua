local path = "C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/win.txt"
local out = io.open(path,"w")
local m = manager.machine
local cpu = m.devices[":maincpu"]
local idata = cpu.spaces["idata"]
local xdata = cpu.spaces["xdata"]
local k1 = m.ioport.ports[":KEYS1"].fields
local start = m.ioport.ports[":KEYS2"].fields["Start (开始)"]
local coin = m.ioport.ports[":P3"].fields["Coin In (投币)"]
local bets={"Bet 1","Bet 2","Bet 3","Bet 4","Bet 5","Bet 6","Bet 7","Bet 8"}
local fr=0
local function rolling()
  local a=xdata:read_u8(0x56); local b=xdata:read_u8(0x57)
  return a==b and (a>>4)==(a&0xF)
end
local coinTbl={}
for i=0,100 do coinTbl[300+i*10]=1; coinTbl[304+i*10]=0 end
local lastStart=-999; local phase=0
emu.register_frame_done(function()
  fr=fr+1
  local cv=coinTbl[fr]; if cv~=nil then coin:set_value(cv) end
  if fr%4==0 then start:set_value(0); for _,b in ipairs(bets) do k1[b]:set_value(0) end end
  if fr-lastStart>400 and rolling() then
    -- 依次按 8 个押注键（每 3 帧一个），然后 Start
    local t=fr
    for _,b in ipairs(bets) do
      -- 用简单延时序列写死：见下方 seq
    end
    lastStart=fr
  end
  -- 用计数器排按键
  local k=(fr-lastStart)
  if k>=1 and k<=24 and k%3==1 then k1[bets[(k+2)//3]]:set_value(1) end
  if k==26 then start:set_value(1) end
  if fr>1200 and fr%20==0 then
    local function hx(a,n) local t={} for i=0,n-1 do t[#t+1]=string.format("%02X",xdata:read_u8(a+i)) end return table.concat(t) end
    out:write(string.format("%d %d %02X %d %s %s %s\n", fr, idata:read_u8(0x55), idata:read_u8(0x52), idata:read_u8(0x53),
      hx(0x30,8), hx(0x40,8), hx(0x56,2)))
    if fr%2000==0 then out:flush() end
  end
  if fr>120000 then out:close(); m:exit() end
end)
