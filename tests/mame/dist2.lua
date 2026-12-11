local path = "C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/dist2.txt"
local out = io.open(path,"w")
local m = manager.machine
local cpu = m.devices[":maincpu"]
local idata = cpu.spaces["idata"]
local xdata = cpu.spaces["xdata"]
local k1 = m.ioport.ports[":KEYS1"].fields
local k2 = m.ioport.ports[":KEYS2"].fields
local coin = m.ioport.ports[":P3"].fields["Coin In (投币)"]
local fr=0
local function rolling()
  local a=xdata:read_u8(0x56); local b=xdata:read_u8(0x57)
  return a==b and (a>>4)==(a&0xF)
end
local coinTbl={}
for i=0,120 do coinTbl[300+i*8]=1; coinTbl[304+i*8]=0 end
local lastStart=-999
emu.register_frame_done(function()
  fr=fr+1
  local cv=coinTbl[fr]; if cv~=nil then coin:set_value(cv) end
  if fr%8==0 then k2["Low (比小)"]:set_value(0); k1["Bet 1"]:set_value(0); k2["Start (开始)"]:set_value(0) end
  if fr%64==0 then k2["Low (比小)"]:set_value(1) end     -- 若有比倍，按「小」清掉
  if fr-lastStart>60 and rolling() then
    k1["Bet 1"]:set_value(1); k2["Start (开始)"]:set_value(1); lastStart=fr
  end
  if fr>1200 and fr%20==0 then
    out:write(string.format("%d %d %02X %d %02X %02X\n", fr,
      idata:read_u8(0x55), idata:read_u8(0x52), idata:read_u8(0x53),
      xdata:read_u8(0x56), xdata:read_u8(0x57)))
    if fr%4000==0 then out:flush() end
  end
  if fr>200000 then out:close(); m:exit() end
end)
