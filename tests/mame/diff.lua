local path = "C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/diff.txt"
local out = io.open(path,"w")
local m = manager.machine
local cpu = m.devices[":maincpu"]
local idata = cpu.spaces["idata"]
local xdata = cpu.spaces["xdata"]
local ports = m.ioport.ports
local function snapI() local t={} for a=0,0x7F do t[a]=idata:read_u8(a) end return t end
local function snapX() local t={} for a=0,0x2FF do t[a]=xdata:read_u8(a) end return t end
local a,b,fa,fb
local fr=0
local coin = ports[":P3"].fields["Coin In (投币)"]
emu.register_frame_done(function()
  fr=fr+1
  if fr==400 then a=snapI(); fa=snapX() end
  if fr>=500 and fr<=520 and (fr%10==0) then coin:set_value(1) end
  if fr>=505 and fr<=525 and (fr%10==5) then coin:set_value(0) end
  if fr==760 then
    b=snapI(); fb=snapX()
    out:write("IDATA diff:/n")
    for k=0,0x7F do if a[k]~=b[k] then out:write(string.format("  %02X: %02X -> %02X\n",k,a[k],b[k])) end end
    out:write("XDATA diff:/n")
    for k=0,0x2FF do if fa[k]~=fb[k] then out:write(string.format("  %03X: %02X -> %02X\n",k,fa[k],fb[k])) end end
    out:close(); m:exit()
  end
end)
